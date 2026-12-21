import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHmac } from 'node:crypto';
import { stores as defaultStores } from './stores.mjs';
import { defaultCategories } from './categories.mjs';
export class QueueError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const ACTIVE = ['waiting', 'called'];
const day = (t) => new Date(t + 9 * 3600000).toISOString().slice(0, 10);
const nextDay = (t) => (Math.floor((t + 9 * 3600000) / 86400000) + 1) * 86400000 - 9 * 3600000;
export function normalizePhone(country, input) {
  if (
    !['JP', 'KR', 'INTL'].includes(country) ||
    typeof input !== 'string' ||
    input.length > 32 ||
    !/^[+\d ().-]+$/.test(input)
  )
    throw new QueueError('invalid_phone');
  const value = input.replace(/[ ().-]/g, '');
  let canonical;
  if (country === 'JP') {
    if (/^0[789]0\d{8}$/.test(value) || /^0\d{9}$/.test(value)) canonical = '+81' + value.slice(1);
    else if (/^\+81[1-9]\d{8,9}$/.test(value)) canonical = value;
  }
  if (country === 'KR') {
    if (/^0\d{9,10}$/.test(value)) canonical = '+82' + value.slice(1);
    else if (/^\+82[1-9]\d{8,9}$/.test(value)) canonical = value;
  }
  if (country === 'INTL' && /^\+[1-9]\d{7,14}$/.test(value)) canonical = value;
  if (!canonical) throw new QueueError('invalid_phone');
  return canonical;
}
export class QueueStore {
  constructor({
    filename = ':memory:',
    secret = 'test-only-not-for-production',
    clock = () => Date.now(),
    seed = true,
    onChange = () => {},
    definitions = defaultStores,
  } = {}) {
    this.db = new DatabaseSync(filename);
    this.secret = secret;
    this.clock = clock;
    this.onChange = onChange;
    this.definitions = definitions;
    this.changed = new Map();
    this.db.exec(`PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS stores(id TEXT PRIMARY KEY,accepting INTEGER NOT NULL DEFAULT 1,average_minutes INTEGER NOT NULL CHECK(average_minutes BETWEEN 2 AND 20));
CREATE TABLE IF NOT EXISTS counters(store_id TEXT NOT NULL,business_day TEXT NOT NULL,seq INTEGER NOT NULL,PRIMARY KEY(store_id,business_day));
CREATE TABLE IF NOT EXISTS waits(id TEXT PRIMARY KEY,store_id TEXT NOT NULL REFERENCES stores(id),owner_hash TEXT NOT NULL,phone_hash TEXT,phone_country TEXT,last4 TEXT,contact_mode TEXT NOT NULL,business_day TEXT NOT NULL,seq INTEGER NOT NULL,party_size INTEGER NOT NULL CHECK(party_size BETWEEN 1 AND 10),seat_pref TEXT NOT NULL CHECK(seat_pref IN ('any','table','counter')),state TEXT NOT NULL CHECK(state IN ('waiting','called','seated','cancelled','missed','expired')),away INTEGER NOT NULL DEFAULT 0,joined_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,called_at INTEGER,deadline_at INTEGER,arrived_at INTEGER,extension_requested_at INTEGER,extension_decision TEXT,extension_used INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1,is_sample INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL,UNIQUE(store_id,business_day,seq));
CREATE UNIQUE INDEX IF NOT EXISTS active_owner ON waits(owner_hash) WHERE state IN ('waiting','called');
CREATE UNIQUE INDEX IF NOT EXISTS active_phone ON waits(phone_hash) WHERE phone_hash IS NOT NULL AND state IN ('waiting','called');
CREATE TABLE IF NOT EXISTS join_requests(owner_hash TEXT NOT NULL,request_key TEXT NOT NULL,payload_hash TEXT NOT NULL,entry_id TEXT NOT NULL REFERENCES waits(id),PRIMARY KEY(owner_hash,request_key));
CREATE TABLE IF NOT EXISTS staff_sessions(token_hash TEXT PRIMARY KEY,store_id TEXT NOT NULL REFERENCES stores(id),expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS commands(store_id TEXT NOT NULL,request_key TEXT NOT NULL,operation TEXT NOT NULL,entry_id TEXT NOT NULL REFERENCES waits(id),PRIMARY KEY(store_id,request_key));
CREATE TABLE IF NOT EXISTS notifications(id TEXT PRIMARY KEY,entry_id TEXT NOT NULL REFERENCES waits(id),kind TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,at INTEGER NOT NULL,action TEXT NOT NULL,store_id TEXT NOT NULL,entry_id TEXT);
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS food_categories(id TEXT PRIMARY KEY,name_ja TEXT NOT NULL UNIQUE,name_ko TEXT NOT NULL UNIQUE,name_en TEXT NOT NULL COLLATE NOCASE UNIQUE,is_custom INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS store_categories(store_id TEXT NOT NULL REFERENCES stores(id),category_id TEXT NOT NULL REFERENCES food_categories(id),position INTEGER NOT NULL,PRIMARY KEY(store_id,category_id));
`);
    this._tx(() => {
      for (const category of defaultCategories)
        this.db
          .prepare('INSERT OR IGNORE INTO food_categories VALUES(?,?,?,?,0,?)')
          .run(category.id, category.name.ja, category.name.ko, category.name.en, this.clock());
      for (const s of definitions)
        this.db
          .prepare('INSERT OR IGNORE INTO stores(id,average_minutes) VALUES(?,?)')
          .run(s.id, s.averageMinutes);
      for (const s of definitions)
        if (!this.db.prepare('SELECT 1 FROM store_categories WHERE store_id=?').get(s.id)) {
          const ids = s.categoryIds || [s.category];
          for (let i = 0; i < ids.length; i++)
            this.db.prepare('INSERT INTO store_categories VALUES(?,?,?)').run(s.id, ids[i], i);
        }
      if (seed && !this.db.prepare("SELECT 1 FROM meta WHERE key='seeded'").get()) {
        for (const s of definitions)
          for (let i = 0; i < s.seedGroups; i++)
            this._insert('sample:' + s.id + ':' + i, s.id, {
              partySize: 1 + (i % 4),
              seatPreference: 'any',
              contactMode: 'browser',
              isSample: true,
            });
        this.db.prepare("INSERT INTO meta VALUES('seeded','1')").run();
      }
    });
  }
  close() {
    this.db.close();
  }
  hash(value) {
    return createHmac('sha256', this.secret).update(value).digest('hex');
  }
  fail(code) {
    throw new QueueError(code);
  }
  _definition(id) {
    const s = this.definitions.find((x) => x.id === id);
    if (!s) this.fail('invalid_store');
    return s;
  }
  _mark(id, reason) {
    this.changed.set(id, reason);
  }
  _audit(action, row) {
    this.db
      .prepare('INSERT INTO audit(at,action,store_id,entry_id) VALUES(?,?,?,?)')
      .run(this.clock(), action, row.store_id, row.id);
  }
  _notify(kind, row) {
    this.db
      .prepare('INSERT INTO notifications VALUES(?,?,?,?)')
      .run(randomUUID(), row.id, kind, this.clock());
  }
  _expire() {
    const n = this.clock(),
      rows = this.db
        .prepare(
          "SELECT * FROM waits WHERE (state='waiting' AND expires_at<=?) OR (state='called' AND (deadline_at<=? OR expires_at<=?))"
        )
        .all(n, n, n);
    for (const r of rows) {
      const state = r.state === 'called' ? 'missed' : 'expired';
      this.db
        .prepare('UPDATE waits SET state=?,version=version+1,updated_at=? WHERE id=?')
        .run(state, n, r.id);
      this._notify(state, r);
      this._audit(state, r);
      this._mark(r.store_id, 'expiry');
    }
  }
  _tx(fn) {
    this.changed = new Map();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this._expire();
      const result = fn();
      this.db.exec('COMMIT');
      const changes = [...this.changed];
      this.changed = new Map();
      for (const [storeId, reason] of changes) {
        try {
          this.onChange({ storeId, reason });
        } catch {}
      }
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      this.changed = new Map();
      if (e instanceof QueueError) throw e;
      if (
        e.code?.startsWith('ERR_SQLITE') &&
        /UNIQUE constraint failed: waits\.(owner_hash|phone_hash)/.test(e.message)
      )
        throw new QueueError('already_waiting');
      throw e;
    }
  }
  _row(id) {
    const r = this.db.prepare('SELECT * FROM waits WHERE id=?').get(id);
    if (!r) this.fail('not_found');
    return r;
  }
  _owned(owner, id) {
    const r = this.db.prepare('SELECT * FROM waits WHERE id=? AND owner_hash=?').get(id, owner);
    if (!r) this.fail('not_found');
    return r;
  }
  _counts(id) {
    return this.db
      .prepare(
        "SELECT count(*) active,sum(CASE WHEN state='called' THEN 1 ELSE 0 END) called,coalesce(sum(party_size),0) people FROM waits WHERE store_id=? AND state IN ('waiting','called')"
      )
      .get(id);
  }
  _estimate(id, ahead) {
    const n = this.db
        .prepare('SELECT average_minutes FROM stores WHERE id=?')
        .get(id).average_minutes,
      min = Math.max(0, ahead * n);
    return { min, max: min + Math.max(5, n * 2), source: 'demo_settings' };
  }
  _store(id) {
    const d = this._definition(id),
      s = this.db.prepare('SELECT * FROM stores WHERE id=?').get(id),
      c = this._counts(id);
    const { seedGroups, prefix, ...pub } = d;
    const categoryIds = this.db
      .prepare('SELECT category_id FROM store_categories WHERE store_id=? ORDER BY position')
      .all(id)
      .map((row) => row.category_id);
    return {
      ...pub,
      kind: 'sample',
      queueEnabled: true,
      category: categoryIds[0] || d.category,
      categoryIds,
      accepting: !!s.accepting,
      averageMinutes: s.average_minutes,
      waitingGroups: c.active,
      calledGroups: c.called || 0,
      waitingPeople: c.people,
      estimate: this._estimate(id, c.active),
    };
  }
  _ticket(r) {
    const ahead =
      r.state === 'waiting'
        ? this.db
            .prepare(
              "SELECT count(*) n FROM waits WHERE store_id=? AND business_day=? AND seq<? AND state IN ('waiting','called')"
            )
            .get(r.store_id, r.business_day, r.seq).n
        : 0;
    return {
      id: r.id,
      storeId: r.store_id,
      number: this._definition(r.store_id).prefix + '-' + String(r.seq).padStart(3, '0'),
      partySize: r.party_size,
      seatPreference: r.seat_pref,
      state: r.state,
      joinedAt: r.joined_at,
      calledAt: r.called_at,
      deadlineAt: r.deadline_at,
      expiresAt: r.expires_at,
      ahead,
      estimate: this._estimate(r.store_id, ahead),
      away: !!r.away,
      arrivedAt: r.arrived_at,
      extension: {
        requested: r.extension_requested_at !== null,
        decision: r.extension_decision,
        used: !!r.extension_used,
      },
      contact: {
        mode: r.contact_mode,
        masked: r.last4
          ? (r.phone_country === 'JP' ? '+81' : r.phone_country === 'KR' ? '+82' : '+••') +
            ' •••• ' +
            r.last4
          : null,
        verified: false,
      },
      isSample: !!r.is_sample,
      version: r.version,
    };
  }
  _insert(owner, id, input) {
    const d = this._definition(id),
      n = this.clock(),
      date = day(n);
    this.db
      .prepare(
        'INSERT INTO counters VALUES(?,?,1) ON CONFLICT(store_id,business_day) DO UPDATE SET seq=seq+1'
      )
      .run(id, date);
    const seq = this.db
        .prepare('SELECT seq FROM counters WHERE store_id=? AND business_day=?')
        .get(id, date).seq,
      entry = 'WAIT-' + randomUUID();
    this.db
      .prepare(
        "INSERT INTO waits(id,store_id,owner_hash,phone_hash,phone_country,last4,contact_mode,business_day,seq,party_size,seat_pref,state,joined_at,expires_at,is_sample,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'waiting',?,?,?,?)"
      )
      .run(
        entry,
        id,
        owner,
        input.phoneHash || null,
        input.phoneCountry || null,
        input.last4 || null,
        input.contactMode,
        date,
        seq,
        input.partySize,
        input.seatPreference,
        n,
        Math.min(n + 6 * 3600000, nextDay(n)),
        input.isSample ? 1 : 0,
        n
      );
    const row = this._row(entry);
    this._audit('joined', row);
    this._mark(id, 'joined');
    return row;
  }
  _key(key) {
    if (typeof key !== 'string' || key.length < 8 || key.length > 100 || !/^[\w-]+$/.test(key))
      this.fail('invalid_request');
  }
  publicStores() {
    return this._tx(() => this.definitions.map((s) => this._store(s.id)));
  }
  publicStore(id) {
    return this._tx(() => this._store(id));
  }
  mine(owner) {
    return this._tx(() => {
      const rows = this.db
          .prepare(
            'SELECT * FROM waits WHERE owner_hash=? ORDER BY joined_at DESC,seq DESC LIMIT 50'
          )
          .all(owner),
        entries = rows.map((r) => this._ticket(r)),
        notifications = this.db
          .prepare(
            'SELECT n.id,n.entry_id entryId,n.kind,n.created_at createdAt FROM notifications n JOIN waits w ON w.id=n.entry_id WHERE w.owner_hash=? ORDER BY n.created_at DESC LIMIT 30'
          )
          .all(owner);
      return {
        entries,
        activeEntry: entries.find((e) => ACTIVE.includes(e.state)) || null,
        notifications,
        demo: true,
      };
    });
  }
  join(owner, input) {
    return this._tx(() => {
      if (!input || input.acceptDemo !== true) this.fail('consent_required');
      this._key(input.idempotencyKey);
      this._definition(input.storeId);
      if (!Number.isInteger(input.partySize) || input.partySize < 1 || input.partySize > 10)
        this.fail('invalid_party_size');
      if (!['any', 'table', 'counter'].includes(input.seatPreference))
        this.fail('invalid_seat_preference');
      if (!['phone', 'browser'].includes(input.contactMode)) this.fail('invalid_request');
      let phone = null;
      if (input.contactMode === 'phone') phone = normalizePhone(input.phoneCountry, input.phone);
      const data = {
          storeId: input.storeId,
          partySize: input.partySize,
          seatPreference: input.seatPreference,
          contactMode: input.contactMode,
          phoneHash: phone ? this.hash('phone:' + phone) : null,
          phoneCountry: phone ? input.phoneCountry : null,
          last4: phone ? phone.slice(-4) : null,
        },
        payload = this.hash(JSON.stringify(data)),
        old = this.db
          .prepare('SELECT * FROM join_requests WHERE owner_hash=? AND request_key=?')
          .get(owner, input.idempotencyKey);
      if (old) {
        if (old.payload_hash !== payload) this.fail('idempotency_conflict');
        return { entry: this._ticket(this._row(old.entry_id)), replayed: true };
      }
      const settings = this.db.prepare('SELECT * FROM stores WHERE id=?').get(input.storeId);
      if (!settings.accepting) this.fail('store_paused');
      const count = this._counts(input.storeId).active;
      if (count >= 40 || count * settings.average_minutes >= 180) this.fail('queue_full');
      if (
        this.db
          .prepare(
            "SELECT 1 FROM waits WHERE (owner_hash=? OR (phone_hash IS NOT NULL AND phone_hash=?)) AND state IN ('waiting','called')"
          )
          .get(owner, data.phoneHash)
      )
        this.fail('already_waiting');
      const row = this._insert(owner, input.storeId, data);
      this.db
        .prepare('INSERT INTO join_requests VALUES(?,?,?,?)')
        .run(owner, input.idempotencyKey, payload, row.id);
      return { entry: this._ticket(row), replayed: false };
    });
  }
  customerAction(owner, id, action, input = {}) {
    return this._tx(() => {
      let r = this._owned(owner, id),
        n = this.clock();
      if (action === 'cancel' && r.state === 'cancelled') return { entry: this._ticket(r) };
      if (!ACTIVE.includes(r.state)) this.fail('invalid_state');
      if (action === 'cancel') {
        this.db
          .prepare("UPDATE waits SET state='cancelled',version=version+1,updated_at=? WHERE id=?")
          .run(n, id);
      } else if (action === 'away') {
        if (r.state !== 'waiting' || typeof input.away !== 'boolean') this.fail('invalid_state');
        this.db
          .prepare('UPDATE waits SET away=?,version=version+1,updated_at=? WHERE id=?')
          .run(input.away ? 1 : 0, n, id);
      } else if (action === 'return') {
        if (r.arrived_at !== null && !r.away) return { entry: this._ticket(r) };
        this.db
          .prepare('UPDATE waits SET away=0,arrived_at=?,version=version+1,updated_at=? WHERE id=?')
          .run(n, n, id);
      } else if (action === 'extension') {
        if (r.state === 'called' && r.extension_decision === 'pending')
          return { entry: this._ticket(r) };
        if (r.state !== 'called' || r.extension_used || r.extension_requested_at !== null)
          this.fail('extension_unavailable');
        this.db
          .prepare(
            "UPDATE waits SET extension_requested_at=?,extension_decision='pending',version=version+1,updated_at=? WHERE id=?"
          )
          .run(n, n, id);
      } else this.fail('invalid_request');
      this._audit(action, r);
      this._mark(r.store_id, action);
      return { entry: this._ticket(this._row(id)) };
    });
  }
  createStaffSession(tokenHash, storeId, accept) {
    return this._tx(() => {
      if (accept !== true) this.fail('consent_required');
      this._definition(storeId);
      const expires = this.clock() + 30 * 60000;
      this.db
        .prepare('INSERT OR REPLACE INTO staff_sessions VALUES(?,?,?)')
        .run(tokenHash, storeId, expires);
      return { active: true, storeId, expiresAt: expires, mode: 'local-demo' };
    });
  }
  staffSession(tokenHash) {
    const s = this.db
      .prepare('SELECT * FROM staff_sessions WHERE token_hash=? AND expires_at>?')
      .get(tokenHash || '', this.clock());
    return s
      ? { active: true, storeId: s.store_id, expiresAt: s.expires_at, mode: 'local-demo' }
      : { active: false, storeId: null, expiresAt: null, mode: 'local-demo' };
  }
  stopStaff(tokenHash) {
    this.db.prepare('DELETE FROM staff_sessions WHERE token_hash=?').run(tokenHash || '');
    return { active: false, storeId: null, expiresAt: null, mode: 'local-demo' };
  }
  _scope(tokenHash) {
    const s = this.staffSession(tokenHash);
    if (!s.active) this.fail('staff_required');
    return s.storeId;
  }
  staffQueue(tokenHash) {
    return this._tx(() => {
      const id = this._scope(tokenHash),
        rows = this.db
          .prepare(
            "SELECT * FROM waits WHERE store_id=? AND (state IN ('waiting','called') OR business_day=?) ORDER BY seq"
          )
          .all(id, day(this.clock())),
        stateCount = (state) => rows.filter((r) => r.state === state).length;
      return {
        store: this._store(id),
        entries: rows.map((r) => this._ticket(r)),
        metrics: {
          waitingGroups: stateCount('waiting') + stateCount('called'),
          calledGroups: stateCount('called'),
          seatedToday: stateCount('seated'),
          cancelledToday: stateCount('cancelled'),
          missedToday: stateCount('missed'),
        },
      };
    });
  }
  _categories() {
    return this.db
      .prepare('SELECT * FROM food_categories ORDER BY is_custom,created_at,rowid')
      .all()
      .map((row) => ({
        id: row.id,
        name: { ja: row.name_ja, ko: row.name_ko, en: row.name_en },
        custom: !!row.is_custom,
      }));
  }
  categories() {
    return this._categories();
  }
  createCategory(tokenHash, input = {}) {
    return this._tx(() => {
      const storeId = this._scope(tokenHash),
        name = {};
      for (const lang of ['ja', 'ko', 'en']) {
        const value = input.name?.[lang];
        if (typeof value !== 'string' || /[<>\u0000-\u001f\u007f]/.test(value))
          this.fail('invalid_category');
        name[lang] = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
        if (!name[lang] || name[lang].length > 36 || /[\u0000-\u001f\u007f]/.test(name[lang]))
          this.fail('invalid_category');
      }
      const known = this._categories();
      if (
        known.some((c) =>
          ['ja', 'ko', 'en'].some(
            (l) => c.name[l].normalize('NFKC').toLocaleLowerCase() === name[l].toLocaleLowerCase()
          )
        )
      )
        this.fail('category_exists');
      if (known.length >= 40) this.fail('category_limit');
      const id = 'custom-' + randomUUID();
      this.db
        .prepare('INSERT INTO food_categories VALUES(?,?,?,?,1,?)')
        .run(id, name.ja, name.ko, name.en, this.clock());
      this._mark(storeId, 'categories');
      return { category: { id, name, custom: true } };
    });
  }
  assignCategories(tokenHash, input = {}) {
    return this._tx(() => {
      const storeId = this._scope(tokenHash),
        ids = input.categoryIds;
      if (input.storeId !== undefined && input.storeId !== storeId) this.fail('scope_forbidden');
      if (
        !Array.isArray(ids) ||
        ids.length < 1 ||
        ids.length > 3 ||
        new Set(ids).size !== ids.length ||
        ids.some(
          (id) =>
            typeof id !== 'string' ||
            !this.db.prepare('SELECT 1 FROM food_categories WHERE id=?').get(id)
        )
      )
        this.fail('invalid_category');
      this.db.prepare('DELETE FROM store_categories WHERE store_id=?').run(storeId);
      ids.forEach((id, i) =>
        this.db.prepare('INSERT INTO store_categories VALUES(?,?,?)').run(storeId, id, i)
      );
      this._mark(storeId, 'store_categories');
      return { store: this._store(storeId) };
    });
  }
  settings(tokenHash, input) {
    return this._tx(() => {
      const id = this._scope(tokenHash);
      if (
        typeof input.accepting !== 'boolean' ||
        !Number.isInteger(input.averageMinutes) ||
        input.averageMinutes < 2 ||
        input.averageMinutes > 20
      )
        this.fail('invalid_request');
      this.db
        .prepare('UPDATE stores SET accepting=?,average_minutes=? WHERE id=?')
        .run(input.accepting ? 1 : 0, input.averageMinutes, id);
      this._mark(id, 'settings');
      return { store: this._store(id) };
    });
  }
  callNext(tokenHash, input) {
    return this._tx(() => {
      const id = this._scope(tokenHash);
      if (input.acceptDemoCall !== true) this.fail('consent_required');
      this._key(input.idempotencyKey);
      const old = this.db
        .prepare('SELECT * FROM commands WHERE store_id=? AND request_key=?')
        .get(id, input.idempotencyKey);
      if (old) {
        if (old.operation !== 'call') this.fail('idempotency_conflict');
        return { entry: this._ticket(this._row(old.entry_id)), replayed: true };
      }
      const row = this.db
        .prepare(
          "SELECT * FROM waits WHERE store_id=? AND state='waiting' ORDER BY business_day,seq LIMIT 1"
        )
        .get(id);
      if (!row) this.fail('no_waiting');
      const n = this.clock(),
        deadline = Math.min(n + this._definition(id).graceMinutes * 60000, row.expires_at);
      this.db
        .prepare(
          "UPDATE waits SET state='called',called_at=?,deadline_at=?,version=version+1,updated_at=? WHERE id=? AND state='waiting'"
        )
        .run(n, deadline, n, row.id);
      this.db
        .prepare('INSERT INTO commands VALUES(?,?,?,?)')
        .run(id, input.idempotencyKey, 'call', row.id);
      this._notify('called', row);
      this._audit('called', row);
      this._mark(id, 'called');
      return { entry: this._ticket(this._row(row.id)), replayed: false };
    });
  }
  staffAction(tokenHash, entryId, action) {
    return this._tx(() => {
      const id = this._scope(tokenHash),
        r = this._row(entryId);
      if (r.store_id !== id) this.fail('scope_forbidden');
      if (
        (action === 'approve-extension' &&
          r.extension_decision === 'approved' &&
          r.extension_used) ||
        (action === 'deny-extension' && r.extension_decision === 'denied')
      )
        return { entry: this._ticket(r) };
      if (
        (action === 'seat' && r.state === 'seated') ||
        (action === 'miss' && r.state === 'missed')
      )
        return { entry: this._ticket(r) };
      if (r.state !== 'called') this.fail('invalid_state');
      const n = this.clock();
      if (action === 'seat' || action === 'miss') {
        const state = action === 'seat' ? 'seated' : 'missed';
        this.db
          .prepare('UPDATE waits SET state=?,version=version+1,updated_at=? WHERE id=?')
          .run(state, n, entryId);
        this._notify(state, r);
      } else if (action === 'approve-extension' || action === 'deny-extension') {
        if (r.extension_decision !== 'pending' || r.extension_used)
          this.fail('extension_unavailable');
        const approve = action === 'approve-extension',
          deadline = approve ? Math.min(r.deadline_at + 5 * 60000, r.expires_at) : r.deadline_at;
        if (approve && deadline <= r.deadline_at) this.fail('extension_unavailable');
        this.db
          .prepare(
            'UPDATE waits SET deadline_at=?,extension_decision=?,extension_used=?,version=version+1,updated_at=? WHERE id=?'
          )
          .run(deadline, approve ? 'approved' : 'denied', approve ? 1 : 0, n, entryId);
        this._notify(approve ? 'extension_approved' : 'extension_denied', r);
      } else this.fail('invalid_request');
      this._audit(action, r);
      this._mark(id, action);
      return { entry: this._ticket(this._row(entryId)) };
    });
  }
  demoArrival(tokenHash, input = {}) {
    return this._tx(() => {
      const id = this._scope(tokenHash),
        partySize = input.partySize ?? 2;
      if (!Number.isInteger(partySize) || partySize < 1 || partySize > 10)
        this.fail('invalid_party_size');
      const count = this._counts(id).active,
        setting = this.db.prepare('SELECT * FROM stores WHERE id=?').get(id);
      if (count >= 40 || count * setting.average_minutes >= 180) this.fail('queue_full');
      return {
        entry: this._ticket(
          this._insert('sample:' + randomUUID(), id, {
            partySize,
            seatPreference: 'any',
            contactMode: 'browser',
            isSample: true,
          })
        ),
      };
    });
  }
}

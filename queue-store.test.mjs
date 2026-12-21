import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { QueueStore, normalizePhone } from './queue-store.mjs';
const initial = Date.parse('2026-11-04T03:00:00Z');
const input = (extra = {}) => ({
  storeId: 'komugi',
  partySize: 2,
  seatPreference: 'any',
  contactMode: 'browser',
  acceptDemo: true,
  idempotencyKey: randomUUID(),
  ...extra,
});
function fixture(t, options = {}) {
  let now = options.now ?? initial;
  const s = new QueueStore({ seed: false, clock: () => now, ...options });
  t.after(() => s.close());
  return { s, tick: (ms) => (now += ms) };
}
function staff(s, id = 'komugi', key = 'staff-key') {
  s.createStaffSession(key, id, true);
  return key;
}
const error = (fn, code) => assert.throws(fn, (e) => e.code === code);
test('six fictional shops and initial sample queues are real stored counts', (t) => {
  const { s } = fixture(t, { seed: true });
  assert.equal(s.publicStores().length, 6);
  assert.equal(s.publicStore('akari').waitingGroups, 8);
  assert.equal(s.publicStore('nagi').waitingGroups, 0);
  assert.equal(
    s.staffQueue(staff(s, 'akari')).entries.every((x) => x.isSample),
    true
  );
});
for (const n of [1, 10])
  test(`party boundary ${n} allowed`, (t) => {
    const { s } = fixture(t);
    assert.equal(s.join('a', input({ partySize: n })).entry.partySize, n);
  });
for (const n of [0, 11, -1, 1.5, '2', null])
  test(`invalid party ${String(n)} rejected`, (t) => {
    const { s } = fixture(t);
    error(() => s.join('a', input({ partySize: n })), 'invalid_party_size');
    assert.equal(s.publicStore('komugi').waitingGroups, 0);
  });
for (const consent of [false, undefined, 'true'])
  test(`explicit consent ${String(consent)}`, (t) => {
    const { s } = fixture(t);
    error(() => s.join('a', input({ acceptDemo: consent })), 'consent_required');
  });
for (const [country, raw, want] of [
  ['JP', '090-1234-5678', '+819012345678'],
  ['JP', '+81 90 1234 5678', '+819012345678'],
  ['JP', '03-1234-5678', '+81312345678'],
  ['KR', '010-1234-5678', '+821012345678'],
  ['KR', '+82 10 1234 5678', '+821012345678'],
  ['INTL', '+1 202 555 0123', '+12025550123'],
])
  test(`normalizes ${country} ${raw.startsWith('+') ? 'international' : 'domestic'} format`, () =>
    assert.equal(normalizePhone(country, raw), want));
for (const [country, raw] of [
  ['JP', 'abc09012345678'],
  ['JP', '1234'],
  ['JP', '+8109012345678'],
  ['KR', '+819012345678'],
  ['INTL', '12345678'],
  ['INTL', '+012345678'],
  ['JP', '０９０１２３４５６７８'],
])
  test(`rejects malformed phone ${country} case ${raw.length}`, () =>
    error(() => normalizePhone(country, raw), 'invalid_phone'));
test('browser-only ticket stores no phone, owner lookup is private', (t) => {
  const { s } = fixture(t);
  const e = s.join('a', input()).entry;
  assert.deepEqual(e.contact, { mode: 'browser', masked: null, verified: false });
  assert.equal(s.mine('a').activeEntry.id, e.id);
  assert.equal(s.mine('b').activeEntry, null);
  error(() => s.customerAction('b', e.id, 'cancel'), 'not_found');
  assert.equal(s.mine('a').activeEntry.state, 'waiting');
});
test('same owner cannot join another shop concurrently', (t) => {
  const { s } = fixture(t);
  s.join('a', input());
  error(() => s.join('a', input({ storeId: 'nagi' })), 'already_waiting');
  assert.equal(s.publicStore('nagi').waitingGroups, 0);
});
test('same normalized phone cross-shop/country duplicate yields no ticket disclosure', (t) => {
  const { s } = fixture(t);
  s.join('a', input({ contactMode: 'phone', phoneCountry: 'JP', phone: '090-1234-5678' }));
  error(
    () =>
      s.join(
        'b',
        input({
          storeId: 'nagi',
          contactMode: 'phone',
          phoneCountry: 'INTL',
          phone: '+819012345678',
        })
      ),
    'already_waiting'
  );
  assert.equal(s.mine('b').entries.length, 0);
});
test('full phone never stored or returned, only HMAC and last4', (t) => {
  const { s } = fixture(t);
  const e = s.join(
    'a',
    input({ contactMode: 'phone', phoneCountry: 'JP', phone: '090-1234-5678' })
  ).entry;
  const rows = s.db.prepare('SELECT * FROM waits').all();
  assert.ok(rows[0].phone_hash.length === 64);
  for (const data of [
    JSON.stringify(rows),
    JSON.stringify(e),
    JSON.stringify(s.publicStores()),
    JSON.stringify(s.staffQueue(staff(s))),
  ]) {
    assert.ok(!data.includes('09012345678'));
    assert.ok(!data.includes('+819012345678'));
  }
  assert.equal(e.contact.masked, '+81 •••• 5678');
  assert.equal(e.contact.verified, false);
  assert.ok(!JSON.stringify(e).includes('owner_hash'));
  assert.ok(!JSON.stringify(s.publicStores()).includes(e.id));
});
test('join retry idempotency and changed payload conflict', (t) => {
  const { s } = fixture(t);
  const p = input(),
    a = s.join('a', p),
    b = s.join('a', p);
  assert.equal(a.entry.id, b.entry.id);
  assert.equal(b.replayed, true);
  error(() => s.join('a', { ...p, partySize: 3 }), 'idempotency_conflict');
  assert.equal(s.publicStore('komugi').waitingGroups, 1);
});
test('invalid store, seat, contact and request key are rejected', (t) => {
  const { s } = fixture(t);
  error(() => s.join('a', input({ storeId: 'other' })), 'invalid_store');
  error(() => s.join('a', input({ seatPreference: 'vip' })), 'invalid_seat_preference');
  error(() => s.join('a', input({ contactMode: 'email' })), 'invalid_request');
  error(() => s.join('a', input({ idempotencyKey: 'x' })), 'invalid_request');
});
test('cancellation releases owner+phone and is idempotent', (t) => {
  const { s } = fixture(t);
  const a = s.join('a', input()).entry;
  assert.equal(s.customerAction('a', a.id, 'cancel').entry.state, 'cancelled');
  assert.equal(s.customerAction('a', a.id, 'cancel').entry.state, 'cancelled');
  assert.equal(s.join('a', input({ storeId: 'nagi' })).entry.state, 'waiting');
});
test('away and self-reported return retain FIFO and do not seat', (t) => {
  const { s } = fixture(t);
  const a = s.join('a', input()).entry,
    b = s.join('b', input()).entry;
  s.customerAction('a', a.id, 'away', { away: true });
  assert.equal(s.mine('a').activeEntry.away, true);
  assert.equal(s.mine('b').activeEntry.ahead, 1);
  const r = s.customerAction('a', a.id, 'return').entry;
  assert.equal(r.state, 'waiting');
  assert.equal(r.away, false);
  assert.ok(r.arrivedAt);
  assert.equal(
    s.callNext(staff(s), { idempotencyKey: randomUUID(), acceptDemoCall: true }).entry.id,
    a.id
  );
  assert.equal(s.mine('b').activeEntry.ahead, 1);
});
test('call-next FIFO and seating lower live counts', (t) => {
  const { s } = fixture(t),
    st = staff(s),
    a = s.join('a', input()).entry,
    b = s.join('b', input()).entry;
  const c = s.callNext(st, { idempotencyKey: randomUUID(), acceptDemoCall: true }).entry;
  assert.equal(c.id, a.id);
  assert.equal(c.state, 'called');
  assert.equal(s.publicStore('komugi').calledGroups, 1);
  assert.equal(s.publicStore('komugi').waitingGroups, 2);
  s.staffAction(st, a.id, 'seat');
  assert.equal(s.publicStore('komugi').waitingGroups, 1);
  assert.equal(s.mine('b').activeEntry.ahead, 0);
  assert.equal(s.staffQueue(st).metrics.seatedToday, 1);
  assert.equal(s.staffAction(st, a.id, 'seat').entry.state, 'seated');
});
test('call retry cannot advance queue twice or duplicate notification', (t) => {
  const { s } = fixture(t),
    st = staff(s);
  s.join('a', input());
  s.join('b', input());
  const p = { idempotencyKey: randomUUID(), acceptDemoCall: true },
    a = s.callNext(st, p),
    b = s.callNext(st, p);
  assert.equal(a.entry.id, b.entry.id);
  assert.equal(s.publicStore('komugi').calledGroups, 1);
  assert.equal(s.mine('a').notifications.filter((x) => x.kind === 'called').length, 1);
});
test('unconsented call and empty queue fail', (t) => {
  const { s } = fixture(t),
    st = staff(s);
  error(() => s.callNext(st, { idempotencyKey: randomUUID() }), 'consent_required');
  error(() => s.callNext(st, { idempotencyKey: randomUUID(), acceptDemoCall: true }), 'no_waiting');
});
test('staff session required, scoped, and expiry enforced', (t) => {
  const { s, tick } = fixture(t);
  error(() => s.staffQueue(null), 'staff_required');
  const a = s.join('a', input({ storeId: 'nagi' })).entry,
    st = staff(s);
  error(() => s.staffAction(st, a.id, 'seat'), 'scope_forbidden');
  assert.equal(s.staffQueue(st).entries.length, 0);
  tick(31 * 60000);
  error(() => s.staffQueue(st), 'staff_required');
});
test('staff explicit consent, revoke and invalid shop', (t) => {
  const { s } = fixture(t);
  error(() => s.createStaffSession('s', 'komugi', false), 'consent_required');
  error(() => s.createStaffSession('s', 'x', true), 'invalid_store');
  staff(s);
  s.stopStaff('staff-key');
  assert.equal(s.staffSession('staff-key').active, false);
});
test('pause blocks new joins but not cancellation', (t) => {
  const { s } = fixture(t),
    st = staff(s),
    a = s.join('a', input()).entry;
  s.settings(st, { accepting: false, averageMinutes: 8 });
  error(() => s.join('b', input()), 'store_paused');
  assert.equal(s.customerAction('a', a.id, 'cancel').entry.state, 'cancelled');
  s.settings(st, { accepting: true, averageMinutes: 8 });
  assert.equal(s.join('b', input()).entry.state, 'waiting');
});
test('ETA reflects configured interval and is explicitly approximate', (t) => {
  const { s } = fixture(t),
    st = staff(s);
  s.join('a', input());
  s.join('b', input());
  s.settings(st, { accepting: true, averageMinutes: 10 });
  assert.deepEqual(s.publicStore('komugi').estimate, { min: 20, max: 40, source: 'demo_settings' });
  assert.equal(s.mine('b').activeEntry.estimate.min, 10);
  error(() => s.settings(st, { accepting: true, averageMinutes: 0 }), 'invalid_request');
});
test('grace request does not extend, staff may approve once', (t) => {
  const { s } = fixture(t),
    st = staff(s),
    a = s.join('a', input()).entry,
    c = s.callNext(st, { idempotencyKey: randomUUID(), acceptDemoCall: true }).entry;
  const r = s.customerAction('a', a.id, 'extension').entry;
  assert.equal(r.deadlineAt, c.deadlineAt);
  assert.equal(r.extension.decision, 'pending');
  assert.equal(s.customerAction('a', a.id, 'extension').entry.deadlineAt, c.deadlineAt);
  const approved = s.staffAction(st, a.id, 'approve-extension').entry;
  assert.equal(approved.deadlineAt, c.deadlineAt + 5 * 60000);
  assert.equal(approved.extension.used, true);
  error(() => s.customerAction('a', a.id, 'extension'), 'extension_unavailable');
  assert.equal(s.staffAction(st, a.id, 'approve-extension').entry.deadlineAt, approved.deadlineAt);
  error(() => s.staffAction(st, a.id, 'deny-extension'), 'extension_unavailable');
});
test('grace denial keeps deadline and cannot be spammed', (t) => {
  const { s } = fixture(t),
    st = staff(s),
    a = s.join('a', input()).entry,
    c = s.callNext(st, { idempotencyKey: randomUUID(), acceptDemoCall: true }).entry;
  s.customerAction('a', a.id, 'extension');
  const denied = s.staffAction(st, a.id, 'deny-extension').entry;
  assert.equal(denied.deadlineAt, c.deadlineAt);
  assert.equal(denied.extension.decision, 'denied');
  assert.equal(s.staffAction(st, a.id, 'deny-extension').entry.deadlineAt, c.deadlineAt);
  error(() => s.customerAction('a', a.id, 'extension'), 'extension_unavailable');
});
test('expired call cannot be extended or seated; next read commits missed', (t) => {
  const { s, tick } = fixture(t),
    st = staff(s),
    a = s.join('a', input()).entry;
  s.callNext(st, { idempotencyKey: randomUUID(), acceptDemoCall: true });
  tick(5 * 60000 + 1);
  error(() => s.customerAction('a', a.id, 'extension'), 'invalid_state');
  assert.equal(s.mine('a').entries[0].state, 'missed');
  error(() => s.staffAction(st, a.id, 'seat'), 'invalid_state');
});
test('cancel-seat conflict never seats cancelled ticket', (t) => {
  const { s } = fixture(t),
    st = staff(s),
    a = s.join('a', input()).entry;
  s.callNext(st, { idempotencyKey: randomUUID(), acceptDemoCall: true });
  s.customerAction('a', a.id, 'cancel');
  error(() => s.staffAction(st, a.id, 'seat'), 'invalid_state');
  assert.equal(s.mine('a').entries[0].state, 'cancelled');
});
test('waiting TTL expires, phone and owner uniqueness is released', (t) => {
  const { s, tick } = fixture(t);
  s.join('a', input({ contactMode: 'phone', phoneCountry: 'JP', phone: '09000001111' }));
  tick(6 * 3600000 + 1);
  assert.equal(s.mine('a').entries[0].state, 'expired');
  assert.equal(
    s.join('b', input({ contactMode: 'phone', phoneCountry: 'JP', phone: '09000001111' })).entry
      .state,
    'waiting'
  );
});
test('JST midnight expires old tickets and daily sequence resets', (t) => {
  const { s, tick } = fixture(t, { now: Date.parse('2026-11-04T14:59:00Z') });
  const a = s.join('a', input()).entry;
  assert.equal(a.number, 'A-001');
  tick(61000);
  assert.equal(s.mine('a').activeEntry, null);
  assert.equal(s.join('a', input()).entry.number, 'A-001');
  assert.equal(s.mine('a').entries.length, 2);
});
test('sample arrival is labeled, scoped and measured', (t) => {
  const { s } = fixture(t),
    st = staff(s, 'nagi');
  const a = s.demoArrival(st, { partySize: 10 }).entry;
  assert.equal(a.isSample, true);
  assert.equal(a.storeId, 'nagi');
  assert.equal(s.publicStore('nagi').waitingPeople, 10);
  assert.equal(s.publicStore('komugi').waitingPeople, 0);
});
test('queue intake stops before estimate exceeds three hours', (t) => {
  const { s } = fixture(t),
    st = staff(s);
  s.settings(st, { accepting: true, averageMinutes: 20 });
  for (let i = 0; i < 9; i++) s.join('a' + i, input());
  error(() => s.join('overflow', input()), 'queue_full');
  assert.equal(s.publicStore('komugi').waitingGroups, 9);
});
test('restart preserves rows and sample seeding occurs once', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ym-persist-')),
    filename = path.join(dir, 'wait.sqlite');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let s = new QueueStore({ filename, secret: 'persist', clock: () => initial, seed: true });
  const a = s.join('owner', input()).entry,
    counts = s.publicStores().map((x) => x.waitingGroups);
  s.close();
  s = new QueueStore({ filename, secret: 'persist', clock: () => initial, seed: true });
  assert.equal(s.mine('owner').activeEntry.id, a.id);
  assert.deepEqual(
    s.publicStores().map((x) => x.waitingGroups),
    counts
  );
  assert.equal(s.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  s.close();
});
async function parallelJoin(t, kind, count) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ym-race-')),
    filename = path.join(dir, 'wait.sqlite'),
    s = new QueueStore({ filename, seed: false, secret: 'worker-secret', clock: () => initial });
  t.after(() => {
    s.close();
    return fs.rm(dir, { recursive: true, force: true });
  });
  const moduleURL = new URL('./queue-store.mjs', import.meta.url).href,
    results = await Promise.all(
      Array.from(
        { length: count },
        (_, i) =>
          new Promise((resolve, reject) => {
            const w = new Worker(
              `const {parentPort,workerData:d}=require('node:worker_threads');import(d.url).then(({QueueStore})=>{const s=new QueueStore({filename:d.file,seed:false,secret:'worker-secret',clock:()=>${initial}});try{const p={storeId:'komugi',partySize:2,seatPreference:'any',contactMode:d.kind==='phone'?'phone':'browser',phoneCountry:'JP',phone:'09000003333',acceptDemo:true,idempotencyKey:'worker-key-'+d.i};const r=s.join(d.kind==='owner'?'shared-owner':'owner-'+d.i,p);parentPort.postMessage({ok:true,number:r.entry.number});}catch(e){parentPort.postMessage({ok:false,error:e.code||e.name});}finally{s.close();}}).catch(e=>{throw e;});`,
              { eval: true, workerData: { url: moduleURL, file: filename, kind, i } }
            );
            w.on('message', resolve);
            w.on('error', reject);
          })
      )
    );
  return { s, results };
}
test('SQLite multi-worker concurrent same-phone joins: exactly one succeeds', async (t) => {
  const { s, results } = await parallelJoin(t, 'phone', 8);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(results.filter((r) => r.error === 'already_waiting').length, 7);
  assert.equal(s.publicStore('komugi').waitingGroups, 1);
});
test('SQLite multi-worker concurrent same-owner joins: exactly one succeeds', async (t) => {
  const { s, results } = await parallelJoin(t, 'owner', 8);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(results.filter((r) => r.error === 'already_waiting').length, 7);
  assert.equal(s.publicStore('komugi').waitingGroups, 1);
});
test('SQLite multi-worker distinct joins: unique FIFO numbers without loss', async (t) => {
  const { s, results } = await parallelJoin(t, 'distinct', 12);
  assert.equal(results.filter((r) => r.ok).length, 12);
  assert.equal(new Set(results.map((r) => r.number)).size, 12);
  assert.equal(s.publicStore('komugi').waitingGroups, 12);
});

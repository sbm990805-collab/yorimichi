import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';

export const DEMO_RESERVATION_VENUE = {
  id: 'demo-reservation-studio',
  name: { ja: 'YORIMICHI 予約体験店（架空）', ko: 'YORIMICHI 예약 체험점(가상)', en: 'YORIMICHI reservation studio (fictional)' },
};
const SLOTS = ['11:00', '13:00', '17:00', '19:00'];
const CAPACITY = 6;
const DAY = 86400000;
const jstDate = now => new Date(now + 9 * 3600000).toISOString().slice(0, 10);
const slotTime = (date, slot) => Date.parse(date + 'T' + slot + ':00+09:00');
export class ReservationError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}

export class ReservationStore {
  constructor({ filename = ':memory:', clock = () => Date.now() } = {}) {
    this.clock = clock;
    this.db = new DatabaseSync(filename);
    this.db.exec(`PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS demo_reservations(
 id TEXT PRIMARY KEY, owner_hash TEXT NOT NULL, venue_id TEXT NOT NULL,
 visit_date TEXT NOT NULL, slot TEXT NOT NULL, party_size INTEGER NOT NULL CHECK(party_size BETWEEN 1 AND 6),
 request_note TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('booked','cancelled')),
 created_at INTEGER NOT NULL, cancelled_at INTEGER,
 request_key TEXT NOT NULL, payload_hash TEXT NOT NULL, UNIQUE(owner_hash,request_key));
CREATE UNIQUE INDEX IF NOT EXISTS demo_reservation_same_slot ON demo_reservations(owner_hash,visit_date,slot) WHERE status='booked';`);
  }
  close() { this.db.close(); }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  config() {
    const now = this.clock(), minDate = jstDate(now), maxDate = jstDate(now + 30 * DAY);
    return { mode: 'demo', realReservation: false, venue: DEMO_RESERVATION_VENUE, capacity: CAPACITY,
      minDate, maxDate, defaultDate: SLOTS.some(s => slotTime(minDate, s) > now) ? minDate : jstDate(now + DAY), timezone: 'Asia/Tokyo', durationMinutes: 120 };
  }
  date(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + 'T00:00:00Z')) || new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) !== value)
      throw new ReservationError('reservation_invalid_date');
    const { minDate, maxDate } = this.config();
    if (value < minDate || value > maxDate) throw new ReservationError('reservation_date_range');
    return value;
  }
  party(value) {
    if (!Number.isInteger(value) || value < 1 || value > CAPACITY) throw new ReservationError('reservation_invalid_party');
    return value;
  }
  owner(value) {
    if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw new ReservationError('reservation_session_required', 401);
    return value;
  }
  availability(date, partySize = 2) {
    this.date(date); this.party(partySize);
    const now = this.clock();
    const counts = new Map(this.db.prepare("SELECT slot,SUM(party_size) AS used FROM demo_reservations WHERE venue_id=? AND visit_date=? AND status='booked' GROUP BY slot").all(DEMO_RESERVATION_VENUE.id, date).map(r => [r.slot, r.used]));
    return { ...this.config(), date, partySize, slots: SLOTS.map(time => {
      const remaining = Math.max(0, CAPACITY - (counts.get(time) || 0)), past = slotTime(date, time) <= now;
      return { time, remaining, past, available: !past && remaining >= partySize };
    }) };
  }
  view(row) {
    return { id: row.id, venueId: row.venue_id, date: row.visit_date, time: row.slot,
      partySize: row.party_size, note: row.request_note, status: row.status,
      createdAt: new Date(row.created_at).toISOString(), cancelledAt: row.cancelled_at === null ? null : new Date(row.cancelled_at).toISOString(),
      past: slotTime(row.visit_date, row.slot) <= this.clock(), canCancel: row.status === 'booked' && slotTime(row.visit_date, row.slot) > this.clock(), mode: 'demo', realReservation: false };
  }
  mine(owner) {
    this.owner(owner);
    return this.db.prepare('SELECT * FROM demo_reservations WHERE owner_hash=? ORDER BY created_at DESC,rowid DESC LIMIT 100').all(owner).map(row => this.view(row));
  }
  book(owner, input) {
    this.owner(owner);
    if (!input || input.venueId !== DEMO_RESERVATION_VENUE.id) throw new ReservationError('reservation_demo_only');
    if (input.acceptDemo !== true) throw new ReservationError('reservation_demo_consent');
    const { date, time, partySize, idempotencyKey } = input;
    if (typeof date !== 'string' || typeof time !== 'string' || !SLOTS.includes(time)) throw new ReservationError('reservation_invalid_slot');
    this.party(partySize);
    if (typeof idempotencyKey !== 'string' || !/^[a-zA-Z0-9-]{8,100}$/.test(idempotencyKey)) throw new ReservationError('reservation_invalid_key');
    const note = input.note ?? '';
    if (typeof note !== 'string' || note.length > 300 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(note)) throw new ReservationError('reservation_invalid_note');
    const hash = createHash('sha256').update(JSON.stringify([input.venueId, date, time, partySize, note])).digest('hex');
    return this.transaction(() => {
      const existing = this.db.prepare('SELECT * FROM demo_reservations WHERE owner_hash=? AND request_key=?').get(owner, idempotencyKey);
      if (existing) {
        if (existing.payload_hash !== hash) throw new ReservationError('reservation_key_conflict', 409);
        return { reservation: this.view(existing), replayed: true };
      }
      this.date(date);
      const slot = this.availability(date, partySize).slots.find(s => s.time === time);
      if (slot.past) throw new ReservationError('reservation_slot_past', 409);
      if (!slot.available) throw new ReservationError('reservation_slot_full', 409);
      if (this.db.prepare("SELECT 1 FROM demo_reservations WHERE owner_hash=? AND visit_date=? AND slot=? AND status='booked'").get(owner, date, time))
        throw new ReservationError('reservation_duplicate', 409);
      const active = this.db.prepare("SELECT visit_date,slot FROM demo_reservations WHERE owner_hash=? AND status='booked'").all(owner).filter(r => slotTime(r.visit_date, r.slot) > this.clock()).length;
      if (active >= 5) throw new ReservationError('reservation_active_limit', 409);
      const id = randomUUID();
      this.db.prepare("INSERT INTO demo_reservations VALUES(?,?,?,?,?,?,?,'booked',?,NULL,?,?)").run(id, owner, DEMO_RESERVATION_VENUE.id, date, time, partySize, note, this.clock(), idempotencyKey, hash);
      return { reservation: this.view(this.db.prepare('SELECT * FROM demo_reservations WHERE id=?').get(id)), replayed: false };
    });
  }
  cancel(owner, id) {
    this.owner(owner);
    return this.transaction(() => {
      const row = this.db.prepare('SELECT * FROM demo_reservations WHERE id=? AND owner_hash=?').get(id, owner);
      if (!row) throw new ReservationError('reservation_not_found', 404);
      if (row.status === 'cancelled') return { reservation: this.view(row), replayed: true };
      if (slotTime(row.visit_date, row.slot) <= this.clock()) throw new ReservationError('reservation_slot_past', 409);
      this.db.prepare("UPDATE demo_reservations SET status='cancelled',cancelled_at=? WHERE id=? AND owner_hash=?").run(this.clock(), id, owner);
      return { reservation: this.view(this.db.prepare('SELECT * FROM demo_reservations WHERE id=?').get(id)), replayed: false };
    });
  }
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { ReservationStore, DEMO_RESERVATION_VENUE } from './reservation-store.mjs';
const now = Date.parse('2026-11-04T01:00:00Z'); // 10:00 JST
const a = 'a'.repeat(64), b = 'b'.repeat(64);
const input = extra => ({ venueId: DEMO_RESERVATION_VENUE.id, acceptDemo: true, date: '2026-11-05', time: '11:00', partySize: 2, idempotencyKey: randomUUID(), ...extra });
const code = expected => error => error.code === expected;
function fixture(t) { const store = new ReservationStore({ clock: () => now }); t.after(() => store.close()); return store; }
test('JST bounds, real date validation, future default and closed slots', t => {
  const s = fixture(t);
  assert.equal(s.config().minDate, '2026-11-04'); assert.equal(s.config().maxDate, '2026-12-04');
  assert.equal(s.config().realReservation, false);
  for (const date of ['2026-02-30', '2026-11-31', '<script>', null]) assert.throws(() => s.availability(date), code('reservation_invalid_date'));
  for (const date of ['2026-11-03', '2026-12-05']) assert.throws(() => s.availability(date), code('reservation_date_range'));
  s.clock = () => Date.parse('2026-11-04T10:00:00Z'); // 19:00, last slot closed
  assert.equal(s.config().defaultDate, '2026-11-05');
  assert.ok(s.availability('2026-11-04').slots.every(x => x.past && !x.available));
  assert.throws(() => s.book(a, input({ date: '2026-11-04', time: '19:00' })), code('reservation_slot_past'));
});
test('only fictional venue, explicit demo consent and bounded input are accepted', t => {
  const s = fixture(t);
  for (const extra of [{ venueId: 'real-ichiran-shibuya' }, { venueId: 'komugi' }]) assert.throws(() => s.book(a, input(extra)), code('reservation_demo_only'));
  assert.throws(() => s.book(a, input({ acceptDemo: false })), code('reservation_demo_consent'));
  for (const partySize of [0, 7, 2.5, '2', null]) assert.throws(() => s.book(a, input({ partySize })), code('reservation_invalid_party'));
  for (const extra of [{ time: '12:00' }, { note: 'x'.repeat(301) }, { note: '\u0000' }, { idempotencyKey: 'x' }]) assert.throws(() => s.book(a, input(extra)));
  assert.throws(() => s.mine('bad'), code('reservation_session_required'));
  assert.equal(s.mine(a).length, 0);
});
test('availability counts guests, cancellation frees capacity, owner data stays private', t => {
  const s = fixture(t), one = s.book(a, input({ partySize: 4, note: '<img src=x>' })).reservation;
  assert.equal(s.availability(one.date, 3).slots[0].available, false);
  assert.equal(s.availability(one.date, 2).slots[0].remaining, 2);
  assert.equal(s.mine(b).length, 0);
  assert.throws(() => s.cancel(b, one.id), code('reservation_not_found'));
  assert.equal(s.mine(a)[0].note, '<img src=x>');
  for (const field of ['owner_hash', 'request_key', 'payload_hash']) assert.equal(field in one, false);
  s.book(b, input()); assert.equal(s.availability(one.date).slots[0].remaining, 0);
  s.cancel(a, one.id); assert.equal(s.availability(one.date).slots[0].remaining, 4);
  assert.equal(s.cancel(a, one.id).replayed, true);
});
test('idempotency survives cancellation and rejects altered payloads without rebooking', t => {
  const s = fixture(t), p = input(), result = s.book(a, p);
  assert.equal(s.book(a, p).reservation.id, result.reservation.id);
  assert.equal(s.book(a, p).replayed, true);
  assert.throws(() => s.book(a, { ...p, partySize: 3 }), code('reservation_key_conflict'));
  assert.throws(() => s.book(a, input()), code('reservation_duplicate'));
  s.cancel(a, result.reservation.id);
  assert.equal(s.book(a, p).reservation.status, 'cancelled');
  assert.equal(s.mine(a).length, 1); assert.equal(s.availability(p.date).slots[0].remaining, 6);
});
test('five upcoming reservations per browser and past cancellation blocked', t => {
  const s = fixture(t);
  for (let i = 5; i <= 9; i++) s.book(a, input({ date: '2026-11-0' + i }));
  assert.throws(() => s.book(a, input({ date: '2026-11-10' })), code('reservation_active_limit'));
  const first = s.mine(a).find(r => r.date === '2026-11-05');
  s.clock = () => Date.parse('2026-11-05T02:00:00Z');
  assert.equal(s.mine(a).find(r => r.id === first.id).canCancel, false);
  assert.throws(() => s.cancel(a, first.id), code('reservation_slot_past'));
  s.book(a, input({ date: '2026-11-10' })); // past records do not consume upcoming limit
});
test('independent SQLite connections racing for the last seats never oversell', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ym-res-race-')), filename = path.join(dir, 'reservations.sqlite');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const init = new ReservationStore({ filename, clock: () => now }); init.close();
  const barrier = new SharedArrayBuffer(4), view = new Int32Array(barrier), workers = [];
  const workerCode = `const {parentPort,workerData}=require('node:worker_threads');(async()=>{const {ReservationStore}=await import(workerData.module);const s=new ReservationStore({filename:workerData.filename,clock:()=>workerData.now});parentPort.postMessage('ready');Atomics.wait(new Int32Array(workerData.barrier),0,0);try{s.book(workerData.owner,workerData.input);parentPort.postMessage('booked')}catch(e){parentPort.postMessage(e.code)}finally{s.close()}})();`;
  const ready = [], results = [];
  for (const owner of [a, b]) {
    const w = new Worker(workerCode, { eval: true, workerData: { module: new URL('./reservation-store.mjs', import.meta.url).href, filename, now, barrier, owner, input: input({ partySize: 6 }) } }); workers.push(w);
    ready.push(new Promise((resolve, reject) => { w.once('message', resolve); w.once('error', reject); }));
    results.push(new Promise((resolve, reject) => { w.on('message', m => { if (m !== 'ready') resolve(m); }); w.once('error', reject); }));
  }
  t.after(() => Promise.all(workers.map(w => w.terminate())));
  await Promise.all(ready); Atomics.store(view, 0, 1); Atomics.notify(view, 0);
  assert.deepEqual((await Promise.all(results)).sort(), ['booked', 'reservation_slot_full']);
  const final = new ReservationStore({ filename, clock: () => now });
  assert.equal(final.availability('2026-11-05').slots[0].remaining, 0); final.close();
});

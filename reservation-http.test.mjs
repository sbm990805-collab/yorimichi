import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createApplication } from './server.mjs';
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ym-res-http-'));
  const app = await createApplication({ dataDir: dir, seed: false, rateLimit: 500, clock: () => Date.parse('2026-11-04T01:00:00Z') });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  t.after(async () => { await app.close(); await fs.rm(dir, { recursive: true, force: true }); });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const client = () => {
    let cookie = '';
    return async (url = '', data, headers = {}) => {
      const res = await fetch(base + '/api/demo-reservations' + url, { method: data ? 'POST' : 'GET', headers: { Cookie: cookie, ...(data ? { Origin: base, 'Content-Type': 'application/json' } : {}), ...headers }, body: data ? JSON.stringify(data) : undefined });
      const value = res.headers.getSetCookie().find(v => v.startsWith('ym_visitor='));
      if (value) cookie = value.split(';')[0];
      return { status: res.status, value: await res.json(), headers: res.headers };
    };
  };
  return { app, dir, client, base };
}
const payload = extra => ({ venueId: 'demo-reservation-studio', acceptDemo: true, date: '2026-11-05', time: '11:00', partySize: 2, idempotencyKey: randomUUID(), ...extra });
test('HTTP booking flow isolates owners, enforces origin and keeps queue database untouched', async t => {
  const { app, client, dir } = await fixture(t), a = client(), b = client();
  const queueBefore = await fs.readFile(path.join(dir, 'wait.sqlite'));
  const config = await a('/config'); await b('/config');
  assert.equal(config.value.realReservation, false);
  assert.equal(config.headers.get('cache-control'), 'no-store');
  assert.ok(config.headers.getSetCookie()[0].includes('HttpOnly'));
  const p = payload(), outcomes = await Promise.all(Array.from({ length: 8 }, () => a('', p)));
  assert.equal(outcomes.filter(r => r.status === 201).length, 1);
  assert.equal(outcomes.filter(r => r.status === 200).length, 7);
  const id = outcomes[0].value.reservation.id;
  assert.equal((await b()).value.reservations.length, 0);
  assert.equal((await b('/' + id + '/cancel', {})).status, 404);
  assert.equal((await a('/' + id + '/cancel', {}, { Origin: 'https://example.com' })).status, 403);
  assert.equal((await a('/' + id + '/cancel', {})).value.reservation.status, 'cancelled');
  assert.equal((await a()).value.reservations.length, 1);
  assert.equal(app.store.mine(app.store.hash('unrelated')).entries.length, 0);
  assert.deepEqual(await fs.readFile(path.join(dir, 'wait.sqlite')), queueBefore);
  assert.equal((await fs.stat(path.join(dir, 'demo-reservations.sqlite'))).mode & 0o777, 0o600);
});
test('HTTP prevents real-store submissions and over-capacity races; anonymous list has no private keys', async t => {
  const { client } = await fixture(t), a = client(), b = client();
  await a('/config'); await b('/config');
  assert.equal((await a('', payload({ venueId: 'real-ginza-hachigou' }))).value.error, 'reservation_demo_only');
  assert.equal((await a('', payload({ acceptDemo: false }))).value.error, 'reservation_demo_consent');
  const results = await Promise.all([a('', payload({ partySize: 6 })), b('', payload({ partySize: 6 }))]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  const availability = await a('/availability?date=2026-11-05&partySize=1');
  assert.equal(availability.value.slots[0].remaining, 0);
  assert.equal((await a('/availability?date=2026-02-30')).status, 400);
  const publicData = JSON.stringify(availability.value);
  for (const key of ['owner_hash', 'payload_hash', 'request_key', 'note', 'idempotencyKey']) assert.ok(!publicData.includes('"' + key + '"'));
});

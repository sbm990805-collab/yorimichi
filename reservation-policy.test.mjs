import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { validateReservationPolicies } from './scripts/build-reservations.mjs';
const data = JSON.parse(await fs.readFile(new URL('./reservation-policies.json', import.meta.url), 'utf8'));
const ui = await fs.readFile(new URL('./public/reservations.js', import.meta.url), 'utf8');
test('policy dates use Japan midnight and reject impossible or future dates', () => {
  const one = {schemaVersion: 1, stores: {venue: {method: 'onsite', sourceUrl: 'https://example.com', checkedAt: '2026-11-05', note: {ja:'案内', ko:'안내', en:'Guidance'}}}};
  const venues = [{id: 'venue'}];
  assert.equal(validateReservationPolicies(one, venues, new Date('2026-11-04T15:01:00Z')), one);
  assert.throws(() => validateReservationPolicies(one, venues, new Date('2026-11-04T14:59:00Z')));
  const invalid=structuredClone(one);invalid.stores.venue.checkedAt='2026-02-30';
  assert.throws(() => validateReservationPolicies(invalid, venues, new Date('2026-11-05T00:00:00Z')));
});
test('booking guidance is branch-specific, sourced, multilingual, and rejects invalid methods/links', () => {
  assert.equal(validateReservationPolicies(data), data);
  for (const edit of [p => { p.stores.fake = Object.values(p.stores)[0]; }, p => { p.stores['real-kiwamiya-fukuoka-parco'].bookingUrl = 'https://example.com'; }, p => { p.stores['real-ginza-hachigou'].bookingUrl = 'javascript:alert(1)'; }, p => { p.stores['real-ginza-hachigou'].note.ko = ''; }]) {
    const copy = structuredClone(data); edit(copy); assert.throws(() => validateReservationPolicies(copy));
  }
});
test('onsite/unknown venues never show an online booking button and text is escaped', () => {
  let lang = 'ko';
  const context = { window: { YM_RESERVATION_POLICIES: data }, document: { addEventListener() {} }, URL };
  vm.runInNewContext(ui, context);
  const module = context.window.YM_RESERVATIONS; module.setup({ lang: () => lang });
  const onsite = module.detail({ id: 'real-kiwamiya-fukuoka-parco' });
  assert.ok(onsite.includes('현장 예약·접수')); assert.ok(onsite.includes('사전 예약을 받지 않습니다'));
  assert.ok(!onsite.includes('공식 예약 페이지 열기'));
  const unknown = module.detail({ id: 'real-unverified', officialUrl: 'javascript:alert(1)' });
  assert.ok(unknown.includes('예약 방법 확인 필요')); assert.ok(!unknown.includes('href='));
  const online = module.detail({ id: 'real-ningyocho-imahan-honten' });
  assert.ok(online.includes('/shops/imahanhonten/reserve')); assert.ok(online.includes('rel="noopener noreferrer"'));
  for (lang of ['ja', 'en', 'ko']) assert.ok(!module.badge({ id: 'unknown' }).includes('undefined'));
});
test('booking review and confirmation work without secure-context randomUUID', async () => {
  const listeners = {}, nodes = new Map(), submissions = [];
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { value: '', checked: true, disabled: false, hidden: false, innerHTML: '', textContent: '', setAttribute() {}, focus() {}, querySelector: () => ({ focus() {} }) });
    return nodes.get(selector);
  };
  node('#reservation-party').value = '2';
  node('input[name="reservation-time"]:checked').value = '11:00';
  const config = { venue: { id: 'demo-reservation-studio', name: { ko: '가상 매장' } }, minDate: '2026-11-05', maxDate: '2026-12-05', defaultDate: '2026-11-06' };
  const context = { window: { YM_RESERVATION_POLICIES: data }, URL, location: { hash: '#reservations' }, crypto: { getRandomValues: bytes => webcrypto.getRandomValues(bytes) },
    document: { addEventListener: (type, fn) => { listeners[type] = fn; }, querySelector: node, querySelectorAll: () => [] },
    fetch: async (url, options) => {
      if (options.method === 'POST') submissions.push(JSON.parse(options.body));
      return { ok: true, json: async () => url.endsWith('/config') ? config : url.includes('/availability') ? { slots: [{ time: '11:00', remaining: 6, available: true }] } : { reservations: [] } };
    },
  };
  vm.runInNewContext(ui, context);
  context.window.YM_RESERVATIONS.setup({ lang: () => 'ko', catalog: () => [] });
  context.window.YM_RESERVATIONS.render({ innerHTML: '' });
  await new Promise(resolve => setImmediate(resolve));
  let prevented = false;
  listeners.submit({ target: { id: 'reservation-form' }, preventDefault: () => { prevented = true; } });
  assert.ok(prevented);
  assert.ok(node('#reservation-preview').innerHTML.includes('시연 예약 확인'));
  const button = { hasAttribute: name => name === 'data-reservation-confirm', dataset: {} };
  await listeners.click({ target: { closest: () => button } });
  assert.equal(submissions.length, 1);
  assert.match(submissions[0].idempotencyKey, /^[a-f0-9]{32}$/);
  assert.equal(submissions[0].date, '2026-11-06');
  assert.equal(submissions[0].partySize, 2);
  assert.equal(submissions[0].acceptDemo, true);
  assert.ok(node('#reservation-status').textContent.includes('시연 예약을 저장'));
});

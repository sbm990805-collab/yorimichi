import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const ctx = {};
vm.runInNewContext(
  await fs.readFile(new URL('./public/venue-guide.js', import.meta.url), 'utf8'),
  ctx
);
const g = ctx.YM_VENUE_GUIDE;
const observation = (patch = {}) => ({
  id: 'o1',
  dayType: 'weekday',
  period: 'lunch',
  eligible: true,
  waitMin: 15,
  waitMax: 15,
  visitedAt: '2025-06-10',
  service: 'dine-in',
  reservation: 'walk-in',
  ...patch,
});
const info = (...observations) => ({ waiting: { observations } });
test('JST date uses venue day, not device timezone', () => {
  assert.equal(g.dayTypeAt('2026-11-06T14:59:59Z'), 'weekday');
  assert.equal(g.dayTypeAt('2026-11-06T15:00:00Z'), 'weekend');
  assert.equal(g.dayTypeAt('2026-11-08T15:00:00Z'), 'weekday');
});
test('visit date, never review publication date, may determine weekday', () => {
  assert.equal(g.dayTypeFromDate('2025-06-10'), 'weekday');
  assert.equal(g.dayTypeFromDate('2025-06-14'), 'weekend');
  assert.equal(g.dayTypeFromDate('2025-06'), 'unknown');
  assert.equal(g.dayTypeFromDate('2025-02-30'), 'unknown');
  assert.equal(g.dayTypeFromDate(null), 'unknown');
  assert.equal(g.dayTypeFromDate('2025-05-05', true), 'holiday');
});
test('time period boundaries are JST and clock-valid', () => {
  for (const [t, p] of [
    ['05:59', 'late'],
    ['06:00', 'morning'],
    ['10:59', 'morning'],
    ['11:00', 'lunch'],
    ['14:00', 'afternoon'],
    ['17:00', 'dinner'],
    ['21:00', 'late'],
    ['24:00', 'unknown'],
    ['12:61', 'unknown'],
  ])
    assert.equal(g.periodFromTime(t), p);
  assert.equal(g.periodAt('2026-11-04T08:00:00Z'), 'dinner');
});
test('no evidence remains insufficient, not a zero-minute estimate', () => {
  for (const i of [
    null,
    info(),
    info(observation({ dayType: 'unknown' })),
    info(observation({ period: 'unknown' })),
  ]) {
    const s = g.waitStats(i, 'weekday', 'lunch');
    assert.equal(s.count, 0);
    assert.equal(s.min, null);
    assert.equal(s.max, null);
    assert.equal(g.waitLabel(s, 'ko'), '자료 부족');
  }
});
test('weekday lunch cannot borrow weekend, holiday or other-time observations', () => {
  const s = g.waitStats(
    info(
      observation(),
      observation({ dayType: 'weekend', waitMin: 50, waitMax: 50 }),
      observation({ dayType: 'holiday', waitMin: 80, waitMax: 80 }),
      observation({ period: 'dinner', waitMin: 90, waitMax: 90 })
    ),
    'weekday',
    'lunch'
  );
  assert.equal(s.count, 1);
  assert.equal(s.max, 15);
});
test('aggregate is observed range, never invented average', () => {
  const s = g.waitStats(
    info(observation(), observation({ waitMin: 30, waitMax: 45, visitedAt: '2024-02' })),
    'weekday',
    'lunch'
  );
  assert.equal(s.min, 15);
  assert.equal(s.max, 45);
  assert.equal(s.count, 2);
  assert.equal(s.from, '2024-02');
  assert.equal(s.to, '2025-06-10');
  assert.equal(s.average, undefined);
  assert.equal(g.waitLabel(s, 'ko'), '15-45분 사례');
});
test('reserved, takeaway and rejected cases do not enter ordinary wait guidance', () => {
  const s = g.waitStats(
    info(
      observation({ reservation: 'reserved' }),
      observation({ service: 'takeaway' }),
      observation({ eligible: false })
    ),
    'weekday',
    'lunch'
  );
  assert.equal(s.count, 0);
});
test('zero is allowed only for explicit eligible no-wait report', () => {
  const s = g.waitStats(info(observation({ waitMin: 0, waitMax: 0 })), 'weekday', 'lunch');
  assert.equal(s.count, 1);
  assert.equal(g.waitLabel(s, 'ko'), '대기 없음 사례');
  assert.equal(g.waitLabel(s, 'en'), 'No wait reported');
});
test('open-ended report never acquires fabricated upper bound', () => {
  const s = g.waitStats(info(observation({ waitMin: 60, waitMax: null })), 'weekday', 'lunch');
  assert.equal(s.min, 60);
  assert.equal(s.max, null);
  assert.equal(s.openEnded, true);
  assert.equal(g.waitLabel(s, 'en'), '60+ min reported');
});
test('invalid numeric waits are excluded rather than coerced to zero', () => {
  const s = g.waitStats(
    info(
      observation({ waitMin: '15' }),
      observation({ waitMin: -1 }),
      observation({ waitMax: 5 }),
      observation({ waitMax: undefined })
    ),
    'weekday',
    'lunch'
  );
  assert.equal(s.count, 0);
});
test('best teaser prefers newest eligible cell and ignores unknown/reserved anecdotes', () => {
  const i = info(
    observation({ visitedAt: '2023-01-01' }),
    observation({ dayType: 'weekend', period: 'dinner', visitedAt: '2025-12-20' }),
    observation({ dayType: 'unknown', visitedAt: '2026-01-01' }),
    observation({ reservation: 'reserved', visitedAt: '2026-02-02' })
  );
  const b = g.bestWait(i);
  assert.equal(b.dayType, 'weekend');
  assert.equal(b.period, 'dinner');
  assert.equal(g.bestWait(info()), null);
});
test('guide leaves original evidence and arrays unchanged', () => {
  const i = info(observation(), observation({ visitedAt: '2024-01-01' })),
    before = JSON.stringify(i);
  g.waitStats(i, 'weekday', 'lunch');
  g.bestWait(i);
  assert.equal(JSON.stringify(i), before);
});
test('all waiting labels remain historical and localized, never live or average', () => {
  for (const lang of ['ja', 'ko', 'en']) {
    const label = g.waitLabel(
      g.waitStats(info(observation({ approximate: true })), 'weekday', 'lunch'),
      lang
    );
    assert.ok(label.includes('15'));
    assert.ok(!/average|평균|현재|現在|live/i.test(label));
  }
});

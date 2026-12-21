import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateVenueInfo } from './scripts/build-venue-info.mjs';
const sample = () => ({
  schemaVersion: 1,
  checkedAt: '2026-11-04',
  stores: {
    'real-test': {
      id: 'real-test',
      operations: {
        hoursText: { ja: '公式営業時間', ko: '공식영업시간', en: 'Official hours' },
        closedText: { ja: '公式休業日', ko: '공식휴무일', en: 'Official closed days' },
        verifiedAt: '2026-11-04',
        sources: [
          {
            url: 'https://example.com/official',
            title: 'Official source',
            checkedAt: '2026-11-04',
          },
        ],
      },
      waiting: {
        checkedAt: '2026-11-04',
        note: { ja: '過去の事例', ko: '과거 사례', en: 'Historical example' },
        observations: [
          {
            id: 'case1',
            measure: 'seating',
            dayType: 'weekday',
            period: 'lunch',
            visitedAt: '2025-06-10',
            datePrecision: 'day',
            dayEvidence: 'date',
            arrivalTime: '12:00',
            periodEvidence: 'clock',
            waitMin: 15,
            waitMax: 15,
            service: 'dine-in',
            reservation: 'walk-in',
            eligible: true,
            summary: {
              ja: '15分の入店待ちの報告',
              ko: '입장 대기15분 사례',
              en: 'A reported15-minute admission queue',
            },
            source: {
              url: 'https://example.net/review',
              title: 'First-person source',
              publishedAt: '2025-06-11',
            },
            exactBranch: true,
            branchEvidence: 'Exact branch title and address matched',
          },
        ],
      },
    },
  },
});
const catalog = [{ id: 'real-test', officialUrl: 'https://example.com/official' }];
const first = (d) => d.stores['real-test'].waiting.observations[0];
test('well-grounded multilingual source data passes without inventing estimates', () =>
  assert.equal(validateVenueInfo(sample(), catalog).schemaVersion, 1));
test('no observations is valid coverage, not a zero-minute assertion', () => {
  const d = sample();
  d.stores['real-test'].waiting.observations = [];
  assert.doesNotThrow(() => validateVenueInfo(d, catalog));
});
test('all real branches must be covered exactly once', () => {
  const d = sample();
  d.stores.extra = {};
  assert.throws(() => validateVenueInfo(d, catalog), /Every actual/);
});
test('all official hours and closure text require three languages', () => {
  const d = sample();
  delete d.stores['real-test'].operations.closedText.ko;
  assert.throws(() => validateVenueInfo(d, catalog), /closedText.ko/);
});
test('official operating evidence cannot be absent', () => {
  const d = sample();
  d.stores['real-test'].operations.sources = [];
  assert.throws(() => validateVenueInfo(d, catalog), /official operating/);
});
test('branch-generic review cannot become exact restaurant queue data', () => {
  const d = sample();
  first(d).exactBranch = false;
  assert.throws(() => validateVenueInfo(d, catalog), /exact branch/);
});
test('numeric strings, negative waits and inverted intervals rejected', () => {
  for (const patch of [{ waitMin: '15' }, { waitMin: -1 }, { waitMax: 5 }]) {
    const d = sample();
    Object.assign(first(d), patch);
    assert.throws(() => validateVenueInfo(d, catalog));
  }
});
test('open-ended waiting keeps its unknown maximum', () => {
  const d = sample();
  first(d).waitMax = null;
  assert.equal(
    validateVenueInfo(d, catalog).stores['real-test'].waiting.observations[0].waitMax,
    null
  );
});
test('month-only visit cannot derive weekday from publication or day1', () => {
  const d = sample();
  Object.assign(first(d), { visitedAt: '2025-06', datePrecision: 'month' });
  assert.throws(() => validateVenueInfo(d, catalog), /weekday must derive/);
});
test('unknown day/time cannot be silently assigned to a familiar bucket', () => {
  for (const patch of [
    { dayEvidence: 'unknown' },
    { periodEvidence: 'unknown' },
    { arrivalTime: '15:00' },
  ]) {
    const d = sample();
    Object.assign(first(d), patch);
    assert.throws(() => validateVenueInfo(d, catalog));
  }
});
test('reservation and takeaway observations cannot be eligible admission estimates', () => {
  for (const patch of [{ reservation: 'reserved' }, { service: 'takeaway' }]) {
    const d = sample();
    Object.assign(first(d), patch);
    assert.throws(() => validateVenueInfo(d, catalog), /takeaway\/reserved/);
    first(d).eligible = false;
    assert.doesNotThrow(() => validateVenueInfo(d, catalog));
  }
});
test('an unknown visit date stays null, distinct from review publication date', () => {
  const d = sample();
  Object.assign(first(d), { datePrecision: 'unknown', dayType: 'unknown', dayEvidence: 'unknown' });
  assert.throws(() => validateVenueInfo(d, catalog), /not publication/);
  first(d).visitedAt = null;
  assert.doesNotThrow(() => validateVenueInfo(d, catalog));
});
test('observation URLs may not inject javascript, credentials or plaintext HTTP', () => {
  for (const value of [
    'javascript:alert(1)',
    'http://example.net/review',
    'https://user:password@example.net/review',
  ]) {
    const d = sample();
    first(d).source.url = value;
    assert.throws(() => validateVenueInfo(d, catalog), /https public/);
  }
});
test('duplicate report IDs rejected rather than inflating count', () => {
  const d = sample();
  d.stores['real-test'].waiting.observations.push({ ...first(d) });
  assert.throws(() => validateVenueInfo(d, catalog), /unique observation/);
});

test('verified legacy official HTTP sites are read-only source links, never insecure review imports', () => {
 const d=sample(); d.stores['real-test'].operations.sources[0].url='http://example.com/official';
 assert.doesNotThrow(()=>validateVenueInfo(d,catalog));
 first(d).source.url='http://example.net/review';
 assert.throws(()=>validateVenueInfo(d,catalog),/https public/);
});

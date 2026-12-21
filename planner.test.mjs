import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const personal = fs.readFileSync(new URL('./public/personal-core.js', import.meta.url), 'utf8');
const core = fs.readFileSync(new URL('./public/planner-core.js', import.meta.url), 'utf8');
const uiSource = fs.readFileSync(new URL('./public/planner.js', import.meta.url), 'utf8');
const catalog = [
  { id: 'real-a', name: { ja: '店A', ko: '가게 A', en: 'Place A' }, address: { ja: '東京都1', ko: '도쿄 1', en: 'Tokyo 1' } },
  { id: 'real-b', name: { ja: '店B', ko: '가게 B', en: 'Place B' }, address: '大阪2' },
  { id: 'real-c', name: { ja: '店C', ko: '가게 C', en: 'Place C' }, address: '京都3' },
];
const record = (date = '', note = '') => ({ planned: true, date, note, updatedAt: '' });
function makeCore() {
  const ctx = vm.createContext({ URLSearchParams, Date, Intl });
  vm.runInContext(personal, ctx); vm.runInContext(core, ctx);
  return ctx;
}
const plain = value => JSON.parse(JSON.stringify(value));

test('plans group chronologically, keep undated last, exclude completed and count missing places without mutation', () => {
  const c = makeCore();
  const records = { 'real-a': record('2026-12-31'), 'real-b': record(), 'real-c': record('2026-11-20'), 'real-missing': record('2026-11-20') };
  const visits = { 'real-a': { completed: true, markedAt: '2026-11-04T01:00:00.000Z' } };
  const before = JSON.stringify({ records, visits, catalog });
  const p = c.YM_PLANNER_CORE.buildPlan(records, visits, catalog, 'ko');
  assert.deepEqual(plain(p.groups.map(g => g.date)), ['2026-11-20', '']);
  assert.equal(p.total, 2); assert.equal(p.unknown, 1); assert.equal(p.completed, 1);
  assert.equal(p.groups[0].entries[0].name, '가게 C');
  assert.equal(JSON.stringify({ records, visits, catalog }), before);
});

test('month filtering does not mutate plans and does not silently include undated or other months', () => {
  const c = makeCore(), p = c.YM_PLANNER_CORE.buildPlan({ 'real-a': record('2026-12-31'), 'real-b': record('2027-01-01'), 'real-c': record() }, {}, catalog);
  const selected = c.YM_PLANNER_CORE.selectMonth(p, '2027-01');
  assert.equal(selected.total, 1); assert.equal(selected.groups[0].entries[0].id, 'real-b'); assert.equal(p.total, 3);
  assert.throws(() => c.YM_PLANNER_CORE.selectMonth(p, '2027-13'), /invalid_month/);
});

test('invalid stored dates, malformed records and completion marks are rejected', () => {
  const c = makeCore();
  for (const records of [null, [], { 'real-a': record('2026-02-30') }, { 'real-a': { ...record(), note: 4 } }])
    assert.throws(() => c.YM_PLANNER_CORE.buildPlan(records, {}, catalog), /invalid_backup/);
  assert.throws(() => c.YM_PLANNER_CORE.buildPlan({ 'real-a': record() }, { 'real-a': { completed: true, markedAt: 'not-a-date' } }, catalog), /invalid_backup/);
});

test('calendar exports dated all-day plans only, keeps stable IDs and excludes private notes by default', () => {
  const c = makeCore(), p = c.YM_PLANNER_CORE.buildPlan({ 'real-a': record('2026-12-31', 'PRIVATE_NOTE'), 'real-b': record() }, {}, catalog, 'ko');
  const first = c.YM_PLANNER_CORE.calendar(p, { now: '2026-11-04T00:00:00Z', description: '개인 계획' });
  const second = c.YM_PLANNER_CORE.calendar(p, { now: '2026-11-05T00:00:00Z' });
  assert.equal((first.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.match(first, /DTSTART;VALUE=DATE:20261231\r\nDURATION:P1D/);
  assert.match(first, /DTSTAMP:20261104T000000Z/); assert.match(first, /TRANSP:TRANSPARENT/);
  assert.equal(first.match(/UID:[^\r]+/)[0], second.match(/UID:[^\r]+/)[0]);
  assert.ok(!first.includes('PRIVATE_NOTE')); assert.ok(!first.includes('real-b'));
});

test('calendar text escapes line injection, folds UTF-8 correctly, and includes notes only on request', () => {
  const c = makeCore(), malicious = '메모,;\\\r\nEND:VCALENDAR\r\nBEGIN:VEVENT ' + '日本語한글🙂'.repeat(80);
  const p = c.YM_PLANNER_CORE.buildPlan({ 'real-a': record('2027-01-01', malicious) }, {}, catalog);
  const result = c.YM_PLANNER_CORE.calendar(p, { includeNotes: true });
  const unfolded = result.replace(/\r\n /g, '');
  assert.match(unfolded, /메모\\,\\;\\\\\\nEND:VCALENDAR\\nBEGIN:VEVENT/);
  assert.equal(result.split('\r\n').filter(l => l === 'BEGIN:VEVENT').length, 1);
  assert.equal(result.split('\r\n').filter(l => l === 'END:VCALENDAR').length, 1);
  for (const line of result.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75);
  assert.ok(!result.includes('\ufffd')); assert.equal(result.replace(/\r\n/g, '').includes('\n'), false);
});

test('calendar refuses an empty or undated-only selection', () => {
  const c = makeCore(), p = c.YM_PLANNER_CORE.buildPlan({ 'real-a': record() }, {}, catalog);
  assert.throws(() => c.YM_PLANNER_CORE.calendar(p), /no_dated_plans/);
});

function ui(records = { 'real-a': record('2026-11-20', 'PRIVATE_NOTE') }) {
  const c = makeCore(), events = {}, windowEvents = {}, nodes = {}, downloads = [], blobs = [], store = new Map([['ym-notebook-v1', JSON.stringify(records)]]);
  const el = id => nodes[id] ||= { innerHTML: '', textContent: '', disabled: false, value: '', setAttribute(k, v) { this[k] = v; } };
  let writes = 0, printCalls = 0, networkCalls = 0;
  Object.assign(c, { location: { hash: '#planner', pathname: '/' }, localStorage: { getItem: key => store.get(key) ?? null, setItem() { writes++; throw Error('No writes allowed'); } }, Blob,
    URL: { createObjectURL: blob => { blobs.push(blob); return 'blob:test'; }, revokeObjectURL() {} }, setTimeout: fn => { fn(); },
    fetch() { networkCalls++; throw Error('No network allowed'); },
    window: { addEventListener: (key, fn) => { windowEvents[key] = fn; }, print: () => { printCalls++; } },
    document: { addEventListener: (key, fn) => { events[key] = fn; }, querySelector: selector => el(selector), createElement: () => { const a = { click() { downloads.push(a); } }; return a; } },
  });
  vm.runInContext(uiSource, c); c.window.YM_PLANNER.setup({ lang: () => 'ko', catalog: () => catalog });
  c.window.YM_PLANNER.render(el('main'));
  const click = key => events.click({ target: { closest: () => ({ hasAttribute: k => k === key }) } });
  return { c, events, windowEvents, store, el, click, downloads, blobs, counts: () => ({ writes, printCalls, networkCalls }) };
}

test('planner display and file export are offline, read-only, and export the latest storage snapshot', async () => {
  const a = ui(); assert.match(a.el('#planner-groups').innerHTML, /가게 A/); assert.equal(a.downloads.length, 0);
  a.store.set('ym-notebook-v1', JSON.stringify({ 'real-b': record('2026-12-01', 'NEW_PRIVATE_NOTE') }));
  a.click('data-planner-export');
  const contents = await a.blobs[0].text();
  assert.match(contents, /real-b\.2026-12-01/); assert.ok(!contents.includes('real-a')); assert.ok(!contents.includes('NEW_PRIVATE_NOTE'));
  assert.equal(a.downloads.length, 1); assert.deepEqual(a.counts(), { writes: 0, printCalls: 0, networkCalls: 0 });
});

test('other-tab completion refreshes the plan, corruption disables export, and print runs only on click', () => {
  const a = ui(); a.click('data-planner-print'); assert.equal(a.counts().printCalls, 1);
  a.store.set('ym-visits-v1', JSON.stringify({ 'real-a': { completed: true, markedAt: '2026-11-04T01:00:00.000Z' } }));
  a.windowEvents.storage({ key: 'ym-visits-v1' }); assert.equal(a.el('[data-planner-export]').disabled, true);
  a.store.set('ym-notebook-v1', '{broken'); a.windowEvents.storage({ key: 'ym-notebook-v1' });
  assert.equal(a.el('#planner-status').role, 'alert'); assert.equal(a.el('[data-planner-print]').disabled, true);
  assert.equal(a.store.get('ym-notebook-v1'), '{broken'); assert.equal(a.counts().writes, 0);
});

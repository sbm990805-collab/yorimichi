import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { catalog } from './catalog.mjs';
import { validateVenueInfo } from './scripts/build-venue-info.mjs';
const read = (p) => fs.readFile(new URL(p, import.meta.url), 'utf8'),
  data = JSON.parse(await read('./restaurant-info.json')),
  app = await read('./public/app.js'),
  ctx = {};
ctx.window = ctx;
for (const file of ['./public/i18n.js', './public/venue-guide.js', './public/venue-info-data.js'])
  vm.runInNewContext(await read(file), ctx);
const g = ctx.YM_VENUE_GUIDE;
test('canonical venue data is validated and exactly matches public payload', () => {
  assert.doesNotThrow(() => validateVenueInfo(data, catalog));
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.YM_VENUE_INFO)), data);
  assert.ok(
    catalog.every((s) => JSON.stringify(s.venueInfo) === JSON.stringify(data.stores[s.id]))
  );
});
test('three contextual actual/clock cases plus two quotes, no fake Yoshinoya zero', () => {
  const a = Object.values(data.stores).flatMap((s) => s.waiting.observations);
  assert.equal(a.length, 5);
  assert.equal(a.filter((o) => o.eligible).length, 3);
  assert.equal(a.filter((o) => o.measure === 'staff-estimate').length, 2);
  assert.equal(data.stores['real-yoshinoya-osaka-kyobashi'].waiting.observations.length, 0);
});
test('Imahan quoted90 is never silently used as an actual90 minute wait', () => {
  const s = data.stores['real-a-asakusa-imahan-kokusai-main'];
  for (const day of ['weekday', 'weekend'])
    for (const period of g.periods) assert.equal(g.waitStats(s, day, period).count, 0);
  assert.ok(s.waiting.observations.every((o) => o.eligible === false));
});
test('CHIBO clock interval remains explicit and arithmetically grounded', () => {
  const s = g.waitStats(data.stores['real-a-chibo-dotonbori-building'], 'weekday', 'dinner');
  assert.equal(s.min, 22);
  assert.equal(s.max, 22);
  assert.equal(s.clockDerived, true);
  assert.ok(g.waitLabel(s, 'ko').includes('기재 시각 차이'));
});
test('provider review datasets and restrictive NC source excluded from public facts', () => {
  for (const s of Object.values(data.stores))
    for (const o of s.waiting.observations) {
      const host = new URL(o.source.url).hostname;
      assert.ok(
        !/tabelog|tripadvisor|wanderlog|yelp|map\.yahoo|trip\.com|shelivesnextdoor/.test(host)
      );
      assert.equal(o.rawTextReproduced, false);
      assert.equal(o.photosReproduced, false);
      assert.ok(o.source.author);
    }
});
test('unknown/conflicting visit dates are not silently replaced by publication date', () => {
  for (const s of Object.values(data.stores))
    for (const o of s.waiting.observations) {
      assert.equal(o.visitedAt, null);
      assert.equal(o.datePrecision, 'unknown');
      assert.ok(o.source.publishedAt);
    }
});
test('no public sample fallback even with zero real venues', () => {
  const start = app.indexOf('  const directoryMode ='),
    end = app.indexOf('  const safeLink', start),
    c = {
      data: { catalog: [], stores: [{ id: 'fake', kind: 'sample' }] },
      real: (s) => s.kind === 'real',
    };
  vm.runInNewContext(
    app.slice(start, end) + ';globalThis.result=discoveryRows();globalThis.mode=directoryMode();',
    c
  );
  assert.equal(c.mode, true);
  assert.equal(c.result.length, 0);
  assert.ok(app.includes("discoveryMode = 'real'"));
  const discover = app.slice(
    app.indexOf('  function discover()'),
    app.indexOf('  function shopPage(')
  );
  assert.ok(!/data-discovery|queuePreview|role="tab"/.test(discover));
});
test('new editorial assets load before the app without external scripts', async () => {
  const html = await read('./public/index.html');
  for (const p of ['/venue-info-data.js', '/venue-guide.js'])
    assert.ok(html.indexOf(p) > 0 && html.indexOf(p) < html.indexOf('/app.js'));
  assert.ok(!/https?:\/\//.test(html));
});

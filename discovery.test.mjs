import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import './public/discovery-core.js';
import { catalog } from './catalog.mjs';
import { directoryCategories as defaultCategories } from './directory-categories.mjs';
import { stores } from './stores.mjs';
const { regions, buildPool, draw, dayKey } = globalThis.YM_DISCOVERY;
test('booking filter includes mixed online venues and keeps unverified distinct', () => {
  const match = globalThis.YM_DISCOVERY.bookingMatches;
  for (const method of ['online', 'mixed', 'onsite', 'phone', 'unknown']) assert.equal(match(method, ''), true);
  assert.equal(match('online', 'online'), true);
  assert.equal(match('mixed', 'online'), true);
  for (const method of ['onsite', 'phone', 'unknown']) {
    assert.equal(match(method, method), true);
    assert.equal(match(method, 'online'), false);
  }
  assert.equal(match('unknown', 'onsite'), false);
  assert.equal(match('online', 'onsite'), false);
  assert.equal(match('unknown', 'invalid'), false);
});
test('every actual region is accurately counted without importing fictional venues', () => {
  const actual = regions(catalog);
  assert.equal(
    actual.reduce((n, r) => n + r.count, 0),
    catalog.length
  );
  assert.deepEqual(
    actual.slice(0, 4).map((r) => r.id),
    ['tokyo', 'osaka', 'kyoto', 'fukuoka']
  );
  for (const r of actual)
    assert.equal(r.count, catalog.filter((s) => s.city === r.id).length);
});
test('preserved sample regions stay independent of the expanded directory', () => {
  assert.deepEqual(regions(stores), [
    { id: 'tokyo', count: 3 },
    { id: 'osaka', count: 2 },
    { id: 'kyoto', count: 1 },
  ]);
});
for (const city of ['tokyo', 'osaka', 'kyoto', 'fukuoka'])
  test(
    city + ' food pool only includes registered matching real branches',
    () => {
      const p = buildPool(catalog, defaultCategories, { city, mode: 'real' });
      const expected = [
        ...new Set(
          catalog.filter((s) => s.city === city).flatMap((s) => s.categoryIds)
        ),
      ].sort();
      assert.deepEqual(p.map((x) => x.categoryId).sort(), expected);
      assert.ok(p.length >= 3);
      assert.ok(
        p.every((x) => x.cityIds.length === 1 && x.cityIds[0] === city)
      );
      for (const x of p)
        assert.ok(
          x.storeIds.every((id) =>
            catalog.some((s) => s.id === id && s.city === city)
          )
        );
    }
  );
test('unknown/empty region has no fabricated cuisine recommendation', () => {
  assert.deepEqual(
    buildPool(catalog, defaultCategories, {
      city: 'unregistered',
      mode: 'real',
    }),
    []
  );
  assert.equal(draw([]), null);
});
test('all-region pool contains exactly the registered real cuisines', () =>
  assert.deepEqual(
    buildPool(catalog, defaultCategories, { mode: 'real' })
      .map((x) => x.categoryId)
      .sort(),
    [...new Set(catalog.flatMap((s) => s.categoryIds))].sort()
  ));
test('actual and sample recommendations never mix identities', () => {
  const mixed = [...catalog, ...stores],
    real = buildPool(mixed, defaultCategories, { mode: 'real' }),
    sample = buildPool(mixed, defaultCategories, { mode: 'sample' });
  assert.ok(
    real.every((x) => x.storeIds.every((id) => id.startsWith('real-')))
  );
  assert.ok(
    sample.every((x) => x.storeIds.every((id) => !id.startsWith('real-')))
  );
});
test('closed sample intake is not recommended; actual opening status is not invented', () => {
  const sample = stores.map((s) => ({ ...s, accepting: false }));
  assert.deepEqual(
    buildPool(sample, defaultCategories, { mode: 'sample' }),
    []
  );
  assert.equal(
    buildPool(catalog, defaultCategories, { mode: 'real' }).length,
    new Set(catalog.flatMap((s) => s.categoryIds)).size
  );
});
test('unknown categories and malformed inputs are ignored safely', () => {
  assert.deepEqual(
    buildPool(
      [{ id: 's', kind: 'real', city: 'tokyo', category: 'unregistered' }],
      defaultCategories,
      { mode: 'real' }
    ),
    []
  );
  assert.deepEqual(buildPool(null, null), []);
  assert.deepEqual(
    buildPool(catalog, defaultCategories, { mode: 'invalid' }),
    []
  );
  assert.deepEqual(regions(null), []);
});
test('duplicate store rows and category ids do not weight the food draw', () => {
  const rows = [
      {
        id: 'r1',
        kind: 'real',
        city: 'tokyo',
        categoryIds: ['ramen', 'ramen'],
      },
      { id: 'r1', kind: 'real', city: 'tokyo', category: 'ramen' },
      { id: 'r2', kind: 'real', city: 'tokyo', category: 'ramen' },
      { id: 's1', kind: 'real', city: 'tokyo', category: 'sukiyaki' },
    ],
    p = buildPool(rows, defaultCategories, { mode: 'real' });
  assert.equal(p.length, 2);
  assert.equal(p.find((x) => x.categoryId === 'ramen').storeCount, 2);
  const counts = { ramen: 0, sukiyaki: 0 };
  for (let i = 0; i < 100; i++)
    counts[draw(p, null, () => i / 100).categoryId]++;
  assert.deepEqual(counts, { ramen: 50, sukiyaki: 50 });
});
test('multi-category stores can match each relevant food exactly once', () => {
  const p = buildPool(
    [
      {
        id: 'multi',
        kind: 'real',
        city: 'tokyo',
        categoryIds: ['ramen', 'donburi'],
      },
    ],
    defaultCategories,
    { mode: 'real' }
  );
  assert.equal(p.length, 2);
  assert.ok(p.every((x) => x.storeCount === 1 && x.storeIds[0] === 'multi'));
});
test('reroll excludes the last cuisine whenever alternatives exist', () => {
  const p = buildPool(catalog, defaultCategories, { mode: 'real' });
  for (const previous of p)
    for (let i = 0; i < 100; i++)
      assert.notEqual(
        draw(p, previous.categoryId, () => i / 100).categoryId,
        previous.categoryId
      );
});
test('a one-food region is honest and returns its only choice', () => {
  const p = buildPool(stores, defaultCategories, {
    city: 'kyoto',
    mode: 'sample',
  });
  assert.equal(p.length, 1);
  assert.equal(draw(p, p[0].categoryId, () => 0).categoryId, p[0].categoryId);
});
test('random endpoints select first and last eligible cuisine', () => {
  const p = buildPool(catalog, defaultCategories);
  assert.equal(draw(p, null, () => 0).categoryId, p[0].categoryId);
  assert.equal(draw(p, null, () => 0.999999).categoryId, p.at(-1).categoryId);
});
for (const value of [-1, 1, NaN, Infinity])
  test('out-of-range RNG rejected ' + String(value), () =>
    assert.throws(
      () => draw([{ categoryId: 'a' }], null, () => value),
      RangeError
    )
  );
for (const [at, want] of [
  ['2026-11-04T14:59:59.999Z', '2026-11-04'],
  ['2026-11-04T15:00:00.000Z', '2026-11-05'],
  ['2026-12-31T15:00:00.000Z', '2027-01-01'],
])
  test('JST daily key ' + at, () => assert.equal(dayKey(new Date(at)), want));
test('invalid date rejected without fake today label', () =>
  assert.throws(() => dayKey(NaN), RangeError));
test('recommendation helpers do not mutate source catalog/categories', () => {
  const before = JSON.stringify([catalog, defaultCategories]);
  regions(catalog);
  const p = buildPool(catalog, defaultCategories);
  draw(p, null, () => 0);
  assert.equal(JSON.stringify([catalog, defaultCategories]), before);
});
const creditSource = await fs.readFile(
    new URL('./public/credits-data.js', import.meta.url),
    'utf8'
  ),
  ctx = {};
vm.runInNewContext(creditSource, ctx);
const credits = ctx.YM_PHOTO_CREDITS;
test('credit page covers all licensed photos and omits optional CC0 author UI', () => {
  assert.equal(
    credits.entries.length,
    catalog.filter((s) => s.photo && !s.photo.license.includes('CC0')).length
  );
  assert.equal(
    credits.optionalPublicDomainCount,
    catalog.filter((s) => s.photo?.license.includes('CC0')).length
  );
  assert.ok(credits.entries.every((e) => !e.license.includes('CC0')));
});
test('mandatory author/work title/source/license/modifications preserved', () => {
  for (const c of credits.entries) {
    assert.ok(c.author);
    assert.match(c.workTitle, /\.jpe?g$/i);
    assert.ok(c.takenAt);
    assert.equal(new URL(c.pageUrl).hostname, 'commons.wikimedia.org');
    assert.equal(new URL(c.licenseUrl).hostname, 'creativecommons.org');
    for (const l of ['ja', 'ko', 'en']) {
      assert.ok(c.name[l]);
      assert.ok(c.modifications[l]);
    }
  }
});
test('credit data matches exact original catalog image rather than unrelated venue', () => {
  for (const c of credits.entries) {
    const s = catalog.find((s) => s.id === c.id);
    assert.ok(s);
    for (const key of [
      'author',
      'license',
      'licenseUrl',
      'pageUrl',
      'originalUrl',
    ])
      assert.equal(c[key], s.photo[key]);
    assert.equal(c.imageUrl, s.photo.url);
  }
});
test('static credits page uses self-hosted assets and normal visible content', async () => {
  const html = await fs.readFile(
      new URL('./public/credits.html', import.meta.url),
      'utf8'
    ),
    css = await fs.readFile(
      new URL('./public/credits.css', import.meta.url),
      'utf8'
    );
  assert.ok(html.includes('credits-main'));
  assert.ok(html.includes('/credits.js'));
  assert.ok(html.includes('/credits-data.js'));
  assert.ok(!/https?:\/\//.test(html));
  assert.ok(!/#credits-main\s*\{[^}]*display:\s*none/.test(css));
});

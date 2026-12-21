import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { directoryCategories } from './directory-categories.mjs';
import './public/discovery-core.js';
const { cuisineCounts } = globalThis.YM_DISCOVERY;
const cats = [{ id: 'ramen' }, { id: 'sushi' }, { id: 'tempura' }];
const rows = [
  { id: 'r1', kind: 'real', city: 'tokyo', categoryIds: ['ramen', 'ramen'] },
  { id: 'r1', kind: 'real', city: 'tokyo', category: 'ramen' },
  { id: 's1', kind: 'real', city: 'osaka', category: 'sushi' },
  {
    id: 'sample',
    kind: 'sample',
    queueEnabled: true,
    city: 'tokyo',
    category: 'ramen',
  },
];
test('public taxonomy has thirteen complete cuisines without changing legacy staff metadata', () => {
  assert.equal(directoryCategories.length, 13);
  assert.equal(new Set(directoryCategories.map((c) => c.id)).size, 13);
  assert.ok(directoryCategories.some((c) => c.id === 'tempura'));
  for (const c of directoryCategories)
    for (const l of ['ja', 'ko', 'en']) assert.ok(c.name[l]);
});
test('category counts deduplicate branches/categories and exclude fictional waitlists', () => {
  assert.deepEqual(cuisineCounts(rows, cats), {
    total: 2,
    counts: { ramen: 1, sushi: 1, tempura: 0 },
  });
  assert.deepEqual(cuisineCounts(rows, cats, 'tokyo'), {
    total: 1,
    counts: { ramen: 1, sushi: 0, tempura: 0 },
  });
  assert.deepEqual(cuisineCounts(rows, cats, 'unregistered'), {
    total: 0,
    counts: { ramen: 0, sushi: 0, tempura: 0 },
  });
});
test('missing input stays empty, not fabricated category coverage', () => {
  assert.deepEqual(cuisineCounts(null, null), { total: 0, counts: {} });
});
test('coverage helper does not mutate catalog metadata', () => {
  const before = JSON.stringify([rows, cats]);
  cuisineCounts(rows, cats);
  assert.equal(JSON.stringify([rows, cats]), before);
});
const app = await fs.readFile(
  new URL('./public/app.js', import.meta.url),
  'utf8'
);
const start = app.indexOf('  const directoryTaxonomy ='),
  end = app.indexOf('  const categoryIds =', start);
test('legacy custom Tempura remains intact while public canonical Tempura appears once', () => {
  const legacy = [
    {
      id: 'custom-old-tempura',
      name: { ja: '天ぷら', ko: '덴푸라', en: 'Tempura' },
      custom: true,
    },
    {
      id: 'custom-new',
      name: { ja: '新しい料理', ko: '새 음식', en: 'New food' },
      custom: true,
    },
  ];
  const ctx = {
    window: { YM_DIRECTORY_CATEGORIES: directoryCategories },
    taxonomy: () => legacy,
  };
  vm.runInNewContext(
    app.slice(start, end) + ';globalThis.result=directoryTaxonomy();',
    ctx
  );
  assert.equal(ctx.result.length, 14);
  assert.ok(ctx.result.some((c) => c.id === 'tempura'));
  assert.ok(!ctx.result.some((c) => c.id === 'custom-old-tempura'));
  assert.equal(legacy[0].id, 'custom-old-tempura');
});
test('selection note escapes curated facts and uses explicit source links', () => {
  assert.ok(app.includes('function selectionPanel(s)'));
  assert.ok(app.includes('esc(tr(selection.reason))'));
  assert.ok(app.includes('external(source.url, esc(source.title))'));
});

test('independent guide references are not mislabeled as restaurant official websites', () => {
  assert.ok(
    app.includes("t(s.officialUrl ? 'officialHours' : 'referenceHours')")
  );
  assert.ok(
    app.includes(
      "t(s.officialUrl ? 'officialInformation' : 'referenceInformation')"
    )
  );
  assert.ok(app.includes("t('officialWebsiteUnverified')"));
});

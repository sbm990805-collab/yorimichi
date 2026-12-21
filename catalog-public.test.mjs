import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { catalog } from './catalog.mjs';
import { directoryCategories } from './directory-categories.mjs';
const read = (p) => fs.readFile(new URL(p, import.meta.url), 'utf8');
const app = await read('./public/app.js');
const ctx = {};
vm.runInNewContext(await read('./public/catalog-data.js'), ctx);
test('published directory matches canonical real catalog exactly', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.YM_CATALOG)), catalog);
});
test('static directory loads before app and does not require a queue-server restart', async () => {
  const html = await read('./public/index.html');
  assert.ok(html.indexOf('/catalog-data.js') > 0);
  assert.ok(html.indexOf('/catalog-data.js') < html.indexOf('/app.js'));
  assert.ok(app.includes('data = currentCatalog(b)'));
  assert.ok(app.includes('data = currentCatalog(data)'));
});
const start = app.indexOf('  function currentCatalog(');
const end = app.indexOf('  async function api(', start);
for (const [label, published] of [
  ['expanded', [{ id: 'real-new' }]],
  ['empty', []],
  ['missing', undefined],
])
  test(
    'catalog refresh prefers ' +
      label +
      ' published directory without sample fallback',
    () => {
      const bootstrap = {
        catalog: [{ id: 'real-old' }],
        stores: [{ id: 'sample' }],
        categories: ['ramen'],
      };
      const c = { window: { YM_CATALOG: published }, bootstrap };
      vm.runInNewContext(
        app.slice(start, end) +
          ';globalThis.result = currentCatalog(bootstrap);',
        c
      );
      assert.deepEqual(c.result.catalog, published ?? bootstrap.catalog);
      assert.deepEqual(c.result.stores, bootstrap.stores);
      assert.equal(bootstrap.catalog[0].id, 'real-old');
    }
  );

test('public directory taxonomy matches canonical thirteen categories', () => {
  assert.deepEqual(
    JSON.parse(JSON.stringify(ctx.YM_DIRECTORY_CATEGORIES)),
    directoryCategories
  );
});

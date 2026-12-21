import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const source = await fs.readFile(new URL('./public/app.js', import.meta.url), 'utf8'),
  translations = await fs.readFile(new URL('./public/i18n.js', import.meta.url), 'utf8'),
  ctx = { window: {} };
vm.runInNewContext(translations, ctx);
const { text, errors } = { text: ctx.window.YM_TEXT, errors: ctx.window.YM_ERRORS };
test('every UI translation has Japanese, Korean, English', () => {
  for (const [k, v] of Object.entries(text)) {
    assert.equal(v.length, 3, k);
    assert.ok(
      v.every((x) => typeof x === 'string' && x.trim().length),
      k
    );
  }
});
test('every visible API error is localized in three languages', () => {
  for (const [k, v] of Object.entries(errors)) {
    assert.equal(v.length, 3, k);
    assert.ok(
      v.every((x) => x.trim()),
      k
    );
  }
});
test('all literal translation keys used in frontend exist', () => {
  for (const m of source.matchAll(/\bt\('([\w-]+)'\)/g)) assert.ok(text[m[1]], m[1]);
});
test('LAN join idempotency does not depend on secure-context randomUUID', () => {
  assert.ok(!source.includes('crypto.randomUUID'));
  assert.ok(source.includes('crypto.getRandomValues'));
});
test('SSE uses public events and a five-second visible-page verification poll', () => {
  assert.ok(source.includes("new EventSource('/api/events')"));
  assert.ok(source.includes("addEventListener('update'"));
  assert.ok(source.includes('if (!document.hidden) schedule()'));
  assert.ok(source.includes('5000'));
});
test('unverified phone, no push, cookie and location limits explicitly localized', () => {
  for (const k of ['phoneNote', 'notificationNote', 'browserNote', 'qrNote', 'estimateNote'])
    assert.ok(text[k].every((x) => x.length > 15));
});
test('no emoji, em dash, native confirm, eval or external scripts', () => {
  assert.ok(!/\p{Extended_Pictographic}|\u2014/u.test(source + translations));
  assert.ok(!/\b(?:eval|confirm)\s*\(/.test(source));
});
test('HTML references only self-hosted application assets', async () => {
  const html = await fs.readFile(new URL('./public/index.html', import.meta.url), 'utf8');
  assert.ok(!/https?:\/\//.test(html));
  assert.ok(html.includes('app.js'));
  assert.ok(html.includes('i18n.js'));
});

test('all user-facing translations use preview wording, not demo', () => {
  for (const dict of [text, errors])
    for (const [k, v] of Object.entries(dict))
      assert.ok(
        v.every((x) => !/demo|デモ|데모/i.test(x)),
        k
      );
  assert.deepEqual(Array.from(text.previewLabel), [
    'サービスプレビュー',
    '서비스 미리보기',
    'Service Preview',
  ]);
});
test('fixed headings, modal and meta description no longer say demo', async () => {
  const html = await fs.readFile(new URL('./public/index.html', import.meta.url), 'utf8');
  assert.ok(!/demo|デモ|데모/i.test(html));
  for (const old of ['LOCAL STAFF DEMO', 'LOCAL DEMO', 'YORIMICHI / DEMO'])
    assert.ok(!source.includes(old));
});
test('sample store descriptions use preview-compatible wording', async () => {
  const { stores } = await import('./stores.mjs');
  for (const s of stores)
    assert.ok(
      Object.values(s.description).every((x) => !/demo|デモ|데모/i.test(x)),
      s.id
    );
});

test('category list renders all options and preserves dirty checkbox input', () => {
  const start = source.indexOf('  function syncStaffCategories()'),
    end = source.indexOf('  function staffData()', start),
    snippet = source.slice(start, end);
  const list = {
      inputs: [],
      insertAdjacentHTML(_where, html) {
        const value = html.match(/value="([^"]+)"/)[1];
        this.inputs.push({ value, checked: false, nextElementSibling: { textContent: '' } });
      },
    },
    form = { dataset: {} },
    cats = [
      { id: 'udon', name: { ko: '우동' } },
      { id: 'ramen', name: { ko: '라멘' } },
    ];
  const context = {
    $: (selector, root) =>
      selector === '#staff-categories'
        ? list
        : selector === '#category-selection-form'
          ? form
          : selector === 'input'
            ? root.inputs[0] || null
            : null,
    $$: (selector, root) => (selector === 'input' ? root.inputs : []),
    categoryIds: (s) => s.categoryIds,
    queue: { store: { categoryIds: ['udon'] } },
    store: () => null,
    session: { storeId: 'nagi' },
    taxonomy: () => cats,
    tr: (name) => name.ko,
    esc: (v) => v,
  };
  vm.runInNewContext(snippet + ';syncStaffCategories();', context);
  assert.equal(list.inputs.length, 2);
  assert.equal(list.inputs[0].checked, true);
  assert.equal(list.inputs[1].checked, false);
  form.dataset.dirty = 'true';
  list.inputs[0].checked = false;
  list.inputs[1].checked = true;
  cats.push({ id: 'tempura', name: { ko: '덴푸라' } });
  vm.runInNewContext('syncStaffCategories();', context);
  assert.equal(list.inputs.length, 3);
  assert.equal(list.inputs[0].checked, false);
  assert.equal(list.inputs[1].checked, true);
  assert.equal(list.inputs[2].checked, false);
});

test('photo display contains no attribution overlay; footer keeps visible credit access', () => {
  const start = source.indexOf('  function photo('),
    end = source.indexOf('  function note(', start),
    photo = source.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(!/figcaption|p\.author|p\.licenseUrl/.test(photo));
  assert.ok(source.includes('/credits.html?lang='));
  assert.ok(source.includes("!b.hasAttribute('data-document')"));
});
test('pure draw helper loads before application script', async () => {
  const html = await fs.readFile(new URL('./public/index.html', import.meta.url), 'utf8');
  const helper = html.indexOf('/discovery-core.js'),
    app = html.indexOf('/app.js');
  assert.ok(helper >= 0 && app > helper);
});

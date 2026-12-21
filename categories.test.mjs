import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { QueueStore } from './queue-store.mjs';
import { defaultCategories } from './categories.mjs';
const clock = () => Date.parse('2026-11-04T03:00:00Z');
const names = { ja: '串揚げ', ko: '쿠시아게', en: 'Kushiage' };
function fixture(t) {
  const s = new QueueStore({ seed: false, clock });
  t.after(() => s.close());
  s.createStaffSession('staff', 'nagi', true);
  return s;
}
const error = (fn, code) => assert.throws(fn, (e) => e.code === code);
test('12 precise food categories cover all four requested cuisines', () => {
  assert.equal(defaultCategories.length, 12);
  for (const id of ['ramen', 'sukiyaki', 'okonomiyaki', 'donburi'])
    assert.ok(defaultCategories.some((c) => c.id === id));
});
test('public category names complete in all languages', (t) => {
  const s = fixture(t);
  for (const c of s.categories()) for (const l of ['ja', 'ko', 'en']) assert.ok(c.name[l]);
});
test('category creation requires a valid local staff scope', (t) => {
  const s = fixture(t);
  error(() => s.createCategory(null, { name: names }), 'staff_required');
  error(() => s.assignCategories(null, { categoryIds: ['udon'] }), 'staff_required');
});
test('custom category creates actual persisted metadata', (t) => {
  const s = fixture(t),
    result = s.createCategory('staff', { name: names });
  assert.equal(result.category.custom, true);
  assert.ok(result.category.id.startsWith('custom-'));
  assert.deepEqual(result.category.name, names);
  assert.equal(s.categories().length, 13);
});
for (const name of [
  { ja: 'a', ko: 'b' },
  { ja: ' ', ko: 'b', en: 'c' },
  { ja: 'x'.repeat(37), ko: 'b', en: 'c' },
  null,
])
  test('invalid custom category rejected ' + JSON.stringify(name), (t) => {
    const s = fixture(t);
    error(() => s.createCategory('staff', { name }), 'invalid_category');
    assert.equal(s.categories().length, 12);
  });
test('duplicate names across any language cannot create redundant categories', (t) => {
  const s = fixture(t);
  s.createCategory('staff', { name: names });
  error(
    () => s.createCategory('staff', { name: { ja: '串カツ', ko: '다른 이름', en: 'KUSHIAGE' } }),
    'category_exists'
  );
  error(
    () => s.createCategory('staff', { name: { ja: 'ラーメン', ko: '별칭', en: 'Noodle' } }),
    'category_exists'
  );
  assert.equal(s.categories().length, 13);
});
test('normalization prevents fullwidth duplicates and trims whitespace', (t) => {
  const s = fixture(t);
  const a = s.createCategory('staff', {
    name: { ja: ' 鍋料理 ', ko: ' 전골 ', en: ' Ｎａｂｅ ' },
  }).category;
  assert.equal(a.name.en, 'Nabe');
  error(
    () => s.createCategory('staff', { name: { ja: '鍋', ko: '나베', en: 'nabe' } }),
    'category_exists'
  );
});
test('categories can be assigned to current shop only and retain other shops', (t) => {
  const s = fixture(t),
    other = s.publicStore('komugi'),
    id = s.createCategory('staff', { name: names }).category.id;
  const result = s.assignCategories('staff', { categoryIds: ['udon', id] });
  assert.deepEqual(result.store.categoryIds, ['udon', id]);
  assert.equal(result.store.category, 'udon');
  assert.deepEqual(s.publicStore('komugi'), other);
  error(
    () => s.assignCategories('staff', { storeId: 'komugi', categoryIds: [id] }),
    'scope_forbidden'
  );
});
for (const ids of [[], ['missing'], ['udon', 'udon'], ['udon', 'ramen', 'cafe', 'sushi'], null])
  test('invalid category selection ' + JSON.stringify(ids), (t) => {
    const s = fixture(t);
    error(() => s.assignCategories('staff', { categoryIds: ids }), 'invalid_category');
    assert.deepEqual(s.publicStore('nagi').categoryIds, ['udon']);
  });
test('category updates publish public invalidation and never alter waits', (t) => {
  const s = fixture(t),
    events = [];
  s.onChange = (e) => events.push(e);
  const before = s.db.prepare('SELECT count(*) n FROM waits').get().n;
  const id = s.createCategory('staff', { name: names }).category.id;
  s.assignCategories('staff', { categoryIds: [id] });
  assert.deepEqual(
    events.map((e) => e.reason),
    ['categories', 'store_categories']
  );
  assert.equal(s.db.prepare('SELECT count(*) n FROM waits').get().n, before);
  assert.ok(events.every((e) => Object.keys(e).sort().join(',') === 'reason,storeId'));
});
test('category limit prevents unbounded metadata growth', (t) => {
  const s = fixture(t);
  for (let i = 0; i < 28; i++)
    s.createCategory('staff', { name: { ja: '分類' + i, ko: '분류' + i, en: 'Category ' + i } });
  error(() => s.createCategory('staff', { name: names }), 'category_limit');
  assert.equal(s.categories().length, 40);
});
test('category creation and shop selection survive restart', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ym-cat-')),
    filename = path.join(dir, 'wait.sqlite');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let s = new QueueStore({ filename, secret: 'persistence-test', seed: false, clock });
  s.createStaffSession('staff', 'nagi', true);
  const id = s.createCategory('staff', { name: names }).category.id;
  s.assignCategories('staff', { categoryIds: [id, 'udon'] });
  s.close();
  s = new QueueStore({ filename, secret: 'persistence-test', seed: false, clock });
  assert.equal(s.categories().length, 13);
  assert.deepEqual(s.publicStore('nagi').categoryIds, [id, 'udon']);
  s.close();
});

test('category HTML/control characters rejected before normalization', (t) => {
  const s = fixture(t);
  for (const ja of ['<script>', 'a\u0000b', 'a\nb'])
    error(
      () => s.createCategory('staff', { name: { ja, ko: '카테고리', en: 'Category' } }),
      'invalid_category'
    );
});

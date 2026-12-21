import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { catalog, catalogEntry } from './catalog.mjs';
import { QueueStore } from './queue-store.mjs';
import { directoryCategories } from './directory-categories.mjs';
const credits = JSON.parse(
  await fs.readFile(new URL('./photo-credits.json', import.meta.url), 'utf8')
);
test('expanded directory has 285 distinct branches with at least ten per cuisine', () => {
  assert.equal(catalog.length, 285);
  assert.equal(new Set(catalog.map((s) => s.id)).size, catalog.length);
  for (const category of directoryCategories) {
    const rows = catalog.filter((s) => s.categoryIds.includes(category.id));
    assert.ok(rows.length >= 10, category.id);
    assert.equal(new Set(rows.map((s) => s.name.ja)).size, rows.length, category.id);
  }
});
test('actual venues are directory-only with no fake queue/price/availability', () => {
  for (const s of catalog) {
    assert.equal(s.kind, 'real');
    assert.equal(s.queueEnabled, false);
    assert.equal(s.hours, null);
    assert.equal(s.budget, null);
    for (const key of [
      'waitingGroups',
      'calledGroups',
      'estimate',
      'accepting',
    ])
      assert.equal(s[key], undefined);
    assert.ok(s.id.startsWith('real-'));
    assert.ok(directoryCategories.some((c) => c.id === s.category));
  }
});
test('real venue names/addresses/original Japanese/source dates are complete', () => {
  for (const s of catalog) {
    for (const l of ['ja', 'ko', 'en']) {
      assert.ok(s.name[l]);
      assert.ok(s.area[l]);
      assert.ok(s.address[l]);
    }
    assert.ok(
      ['http:', 'https:'].includes(
        new URL(s.officialUrl || s.source.url).protocol
      )
    );
    assert.ok(['2026-11-04', '2026-11-05'].includes(s.source.checkedAt));
    assert.ok(catalogEntry(s.id));
  }
  assert.equal(catalogEntry('missing'), null);
});
test('actual restaurant cannot be joined or opened as a sample staff scope', () => {
  const s = new QueueStore({ seed: false });
  try {
    for (const real of catalog) {
      assert.throws(
        () =>
          s.join('owner', {
            storeId: real.id,
            partySize: 2,
            seatPreference: 'any',
            contactMode: 'browser',
            acceptDemo: true,
            idempotencyKey: 'real-join-request',
          }),
        (e) => e.code === 'invalid_store'
      );
      assert.throws(
        () => s.createStaffSession('staff', real.id, true),
        (e) => e.code === 'invalid_store'
      );
    }
    assert.equal(s.db.prepare('SELECT count(*) n FROM waits').get().n, 0);
  } finally {
    s.close();
  }
});
for (const s of catalog.filter((s) => s.photo))
  test('licensed actual photo integrity ' + s.id, async () => {
    const p = s.photo,
      bytes = await fs.readFile(new URL('./public' + p.url, import.meta.url)),
      credit = credits.images.find((x) => x.id === s.id);
    assert.equal(bytes[0], 255);
    assert.equal(bytes[1], 216);
    assert.ok(bytes.length > 20000 && bytes.length < 2000000);
    assert.equal(
      createHash('sha256').update(bytes).digest('hex'),
      credit.displaySha256
    );
    assert.ok(p.author);
    assert.ok(p.license);
    assert.equal(new URL(p.pageUrl).hostname, 'commons.wikimedia.org');
    assert.equal(new URL(p.licenseUrl).hostname, 'creativecommons.org');
    assert.ok(p.takenAt);
    assert.equal(p.historical, true);
    for (const l of ['ja', 'ko', 'en']) assert.ok(p.modifications[l]);
  });
test('sample identities are not renamed into actual restaurant waitlists', () => {
  const s = new QueueStore({ seed: false });
  try {
    const ids = s.publicStores().map((x) => x.id);
    assert.deepEqual(ids, [
      'komugi',
      'akari',
      'tsubame',
      'nagi',
      'midoritei',
      'maru',
    ]);
    assert.ok(catalog.every((real) => !ids.includes(real.id)));
  } finally {
    s.close();
  }
});

test('missing photographs remain explicit and are never replaced with unrelated assets', async () => {
  const app = await fs.readFile(
    new URL('./public/app.js', import.meta.url),
    'utf8'
  );
  assert.ok(app.includes("t(real(s) ? 'photoUnavailable'"));
  assert.ok(
    catalog.every((s) => s.photo === null || s.photo?.url.startsWith('/media/'))
  );
});

test('editorial choices have grounded trilingual reasons and dated sources', () => {
  for (const s of catalog) {
    for (const l of ['ja', 'ko', 'en'])
      assert.ok(s.notability?.reason?.[l]?.trim(), s.id + '.' + l);
    assert.ok(s.notability.sources.length, s.id);
    for (const source of s.notability.sources) {
      assert.ok(source.title && ['2026-11-04', '2026-11-05'].includes(source.checkedAt));
      assert.ok(['http:', 'https:'].includes(new URL(source.url).protocol));
    }
  }
});

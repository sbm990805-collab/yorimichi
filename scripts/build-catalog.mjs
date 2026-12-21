import fs from 'node:fs/promises';
import { catalog } from '../catalog.mjs';
import { directoryCategories } from '../directory-categories.mjs';
const ids = new Set();
for (const s of catalog) {
  if (!s.id.startsWith('real-') || ids.has(s.id))
    throw new Error('Unique real branch ID required');
  ids.add(s.id);
  if (!directoryCategories.some((c) => c.id === s.category))
    throw new Error('Unknown category: ' + s.id);
  if (!s.venueInfo || s.queueEnabled !== false)
    throw new Error('Read-only venue information required');
  for (const field of ['name', 'area', 'address', 'description'])
    for (const lang of ['ja', 'ko', 'en'])
      if (!s[field]?.[lang]?.trim())
        throw new Error('Missing ' + field + '.' + lang + ': ' + s.id);
  const official = new URL(s.officialUrl || s.source?.url);
  if (
    !['http:', 'https:'].includes(official.protocol) ||
    official.username ||
    official.password
  )
    throw new Error('Public official source required');
  if (
    !Array.isArray(s.categoryIds) ||
    s.categoryIds.length !== 1 ||
    s.categoryIds[0] !== s.category
  )
    throw new Error(
      'Exactly one editorial cuisine per branch required: ' + s.id
    );
  if (s.notability) {
    for (const lang of ['ja', 'ko', 'en'])
      if (!s.notability.reason?.[lang]?.trim())
        throw new Error('Multilingual selection note required: ' + s.id);
    if (!s.notability.sources?.length)
      throw new Error('Selection sources required: ' + s.id);
    for (const src of s.notability.sources) {
      if (
        !src.title?.trim() ||
        !/^\d{4}-\d{2}-\d{2}$/.test(src.checkedAt || '') ||
        !['http:', 'https:'].includes(new URL(src.url).protocol)
      )
        throw new Error('Invalid selection source: ' + s.id);
    }
  }
}
const payload = JSON.stringify(catalog)
  .replaceAll('<', '\\u003c')
  .replaceAll('\u2028', '\\u2028')
  .replaceAll('\u2029', '\\u2029');
const output = new URL('../public/catalog-data.js', import.meta.url);
await fs.writeFile(
  new URL('../public/catalog-data.js.tmp', import.meta.url),
  "'use strict';\n// Generated from the verified read-only restaurant catalog.\nglobalThis.YM_DIRECTORY_CATEGORIES = " +
    JSON.stringify(directoryCategories) +
    ';\n' +
    'globalThis.YM_CATALOG = ' +
    payload +
    ';\n'
);
await fs.rename(
  new URL('../public/catalog-data.js.tmp', import.meta.url),
  output
);
console.log(
  'Published ' +
    catalog.length +
    ' actual venues without restarting the queue server.'
);

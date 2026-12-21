import fs from 'node:fs/promises';
const source = JSON.parse(
  await fs.readFile(new URL('../real-restaurants.json', import.meta.url), 'utf8')
);
const entries = [];
let optionalCount = 0;
for (const s of source) {
  const p = s.photo;
  if (!p) continue;
  if (/\bCC0\b/i.test(p.license)) {
    optionalCount++;
    continue;
  }
  // Additional CC licenses are explicitly reviewed for the newly added historical photos.
  if (!['CC BY 2.0', 'CC BY 3.0', 'CC BY 4.0', 'CC BY-SA 2.0', 'CC BY-SA 3.0', 'CC BY-SA 4.0'].includes(p.license))
    throw new Error('Review unsupported image license before publication');
  const expectedLicense = 'https://creativecommons.org/licenses/' + (p.license.includes('BY-SA') ? 'by-sa/' : 'by/') + p.license.match(/\d\.\d$/)[0] + '/';
  if (p.licenseUrl.replace(/\/$/, '') !== expectedLicense.replace(/\/$/, ''))
    throw new Error('Image license URL must match the reviewed license');
  const page = new URL(p.pageUrl);
  if (page.hostname !== 'commons.wikimedia.org') throw new Error('Unexpected image source');
  const title = decodeURIComponent(page.pathname.replace(/^\/wiki\/File:/, '')).replaceAll(
    '_',
    ' '
  );
  entries.push({
    id: s.id,
    name: s.name,
    imageUrl: p.url,
    workTitle: title,
    author: p.author,
    pageUrl: p.pageUrl,
    originalUrl: p.originalUrl,
    license: p.license,
    licenseUrl: p.licenseUrl,
    takenAt: p.takenAt,
    modifications: p.modifications,
  });
}
const result = { entries, optionalPublicDomainCount: optionalCount };
await fs.writeFile(
  new URL('../public/credits-data.js', import.meta.url),
  "'use strict';\n// Required photograph credits generated from the verified catalog.\nglobalThis.YM_PHOTO_CREDITS = " +
    JSON.stringify(result, null, 2) +
    ';\n'
);
console.log({ requiredCredits: entries.length, optionalCC0CreditsOmittedFromUI: optionalCount });

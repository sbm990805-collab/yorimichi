import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { catalog } from '../catalog.mjs';
const root = new URL('../', import.meta.url);
export function validateReservationPolicies(data, venues = catalog, now = new Date()) {
  const ids = new Set(venues.map(v => v.id));
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Tokyo'}).format(now);
  if (data?.schemaVersion !== 1 || !data.stores || Array.isArray(data.stores)) throw Error('reservation schema');
  const url = value => {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password) throw Error('reservation https URL');
  };
  for (const [id, policy] of Object.entries(data.stores)) {
    if (!ids.has(id) || !['online', 'onsite', 'mixed', 'phone'].includes(policy.method)) throw Error('reservation branch/method: ' + id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(policy.checkedAt) || !Number.isFinite(Date.parse(policy.checkedAt+'T00:00:00Z')) || new Date(policy.checkedAt+'T00:00:00Z').toISOString().slice(0,10) !== policy.checkedAt || policy.checkedAt > today) throw Error('reservation checked date');
    url(policy.sourceUrl);
    if (policy.contactSourceUrl) url(policy.contactSourceUrl);
    for (const lang of ['ja', 'ko', 'en']) if (!policy.note?.[lang]?.trim()) throw Error('reservation translation: ' + id);
    if (['online', 'mixed'].includes(policy.method)) url(policy.bookingUrl);
    else if (policy.bookingUrl) throw Error('reservation unavailable booking link');
    if (policy.method === 'phone' && !/^\+\d{9,15}$/.test(policy.phone)) throw Error('reservation public phone');
  }
  return data;
}
export async function buildReservationPolicies() {
  const data = validateReservationPolicies(JSON.parse(await fs.readFile(new URL('reservation-policies.json', root), 'utf8')));
  await fs.writeFile(new URL('public/reservation-data.js', root), '// Generated from reservation-policies.json; no runtime network calls.\nwindow.YM_RESERVATION_POLICIES = ' + JSON.stringify(data, null, 2) + ';\n');
  return Object.keys(data.stores).length;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) console.log('Reservation policies:', await buildReservationPolicies());

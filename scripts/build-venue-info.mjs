import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
const root = new URL('../', import.meta.url);
const ctx = {};
vm.runInNewContext(
  await fs.readFile(new URL('public/venue-guide.js', root), 'utf8'),
  ctx
);
const guide = ctx.YM_VENUE_GUIDE;
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const language = (value, at) => {
  for (const l of ['ja', 'ko', 'en'])
    assert(typeof value?.[l] === 'string' && value[l].trim(), at + '.' + l);
};
const isoDate = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  guide.dayTypeFromDate(value) !== 'unknown';
const url = (value, at, publicOfficialHttp = false) => {
  let u;
  try {
    u = new URL(value);
  } catch {}
  assert(
    (u?.protocol === 'https:' ||
      (publicOfficialHttp && u?.protocol === 'http:')) &&
      !u.username &&
      !u.password,
    at +
      (publicOfficialHttp
        ? ': public official HTTP(S) URL required'
        : ': https public URL required')
  );
};
export function validateVenueInfo(data, catalog) {
  assert(data?.schemaVersion === 1, 'schemaVersion');
  assert(isoDate(data.checkedAt), 'checkedAt');
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
  }).format(new Date());
  assert(data.checkedAt <= today, 'Future checkedAt rejected');
  assert(data.stores && !Array.isArray(data.stores), 'stores');
  assert(
    Object.keys(data.stores).length === catalog.length,
    'Every actual branch must be represented'
  );
  const ids = new Set();
  for (const restaurant of catalog) {
    const info = data.stores[restaurant.id],
      at = restaurant.id;
    assert(info?.id === restaurant.id, at + ': exact branch ID');
    const op = info.operations;
    for (const key of ['hoursText', 'closedText'])
      language(op?.[key], at + '.operations.' + key);
    for (const key of ['lastOrderText', 'noticeText'])
      if (op?.[key]) language(op[key], at + '.operations.' + key);
    assert(isoDate(op?.verifiedAt), at + '.verifiedAt');
    assert(
      Array.isArray(op?.sources) && op.sources.length,
      at + ': official operating source required'
    );
    for (const source of op.sources) {
      url(source.url, at + '.officialSource', true);
      assert(
        typeof source.title === 'string' && source.title.trim(),
        at + '.officialTitle'
      );
      assert(isoDate(source.checkedAt), at + '.source.checkedAt');
    }
    const waiting = info.waiting;
    assert(isoDate(waiting?.checkedAt), at + '.waiting.checkedAt');
    language(waiting.note, at + '.waiting.note');
    assert(Array.isArray(waiting.observations), at + '.observations');
    for (const o of waiting.observations) {
      assert(
        typeof o.id === 'string' && !ids.has(o.id),
        at + ': unique observation ID'
      );
      ids.add(o.id);
      assert(
        ['weekday', 'weekend', 'holiday', 'unknown'].includes(o.dayType),
        at + ': dayType'
      );
      assert([...guide.periods, 'unknown'].includes(o.period), at + ': period');
      assert(
        Number.isSafeInteger(o.waitMin) && o.waitMin >= 0,
        at + ': numeric wait minimum'
      );
      assert(
        o.waitMax === null ||
          (Number.isSafeInteger(o.waitMax) && o.waitMax >= o.waitMin),
        at + ': upper bound'
      );
      assert(
        ['dine-in', 'takeaway', 'unknown'].includes(o.service),
        at + ': service'
      );
      assert(
        ['walk-in', 'reserved', 'unknown'].includes(o.reservation),
        at + ': reservation'
      );
      assert(typeof o.eligible === 'boolean', at + ': reviewed eligibility');
      assert(
        [
          'admission',
          'seating',
          'admission-or-seating',
          'clock-derived',
          'staff-estimate',
          'pre-opening',
          'unknown',
        ].includes(o.measure),
        at + ': wait measurement'
      );
      if (o.eligible)
        assert(
          [
            'admission',
            'seating',
            'admission-or-seating',
            'clock-derived',
          ].includes(o.measure),
          at + ': quoted or pre-opening time excluded'
        );
      if (o.measure === 'clock-derived') {
        const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
        assert(
          guide.periodFromTime(o.arrivalTime) !== 'unknown' &&
            guide.periodFromTime(o.endTime) !== 'unknown',
          at + ': clock evidence'
        );
        const difference =
          (minutes(o.endTime) - minutes(o.arrivalTime) + 1440) % 1440;
        assert(
          o.waitMin === difference && o.waitMax === difference,
          at + ': clock arithmetic'
        );
      }
      if (o.eligible)
        assert(
          o.service !== 'takeaway' && o.reservation !== 'reserved',
          at + ': takeaway/reserved excluded from ordinary queue'
        );
      assert(
        ['day', 'month', 'year', 'unknown'].includes(o.datePrecision),
        at + ': datePrecision'
      );
      if (o.datePrecision === 'day')
        assert(isoDate(o.visitedAt), at + ': exact visit date');
      if (o.datePrecision === 'month')
        assert(
          /^\d{4}-(0[1-9]|1[0-2])$/.test(o.visitedAt || ''),
          at + ': month date'
        );
      if (o.datePrecision === 'year')
        assert(/^\d{4}$/.test(o.visitedAt || ''), at + ': year date');
      if (o.datePrecision === 'unknown')
        assert(
          o.visitedAt === null,
          at + ': unknown visit date is not publication date'
        );
      assert(
        ['stated', 'date', 'unknown'].includes(o.dayEvidence),
        at + ': day evidence'
      );
      if (o.dayType !== 'unknown')
        assert(
          o.dayEvidence !== 'unknown',
          at + ': weekday/weekend evidence required'
        );
      if (o.dayEvidence === 'date')
        assert(
          o.datePrecision === 'day' &&
            o.dayType === guide.dayTypeFromDate(o.visitedAt),
          at + ': weekday must derive from visit date, not publication'
        );
      assert(
        ['clock', 'meal', 'stated', 'unknown'].includes(o.periodEvidence),
        at + ': period evidence'
      );
      if (o.period !== 'unknown')
        assert(
          o.periodEvidence !== 'unknown',
          at + ': time-period evidence required'
        );
      if (o.arrivalTime !== null)
        assert(
          guide.periodFromTime(o.arrivalTime) !== 'unknown',
          at + ': valid local arrival time'
        );
      if (o.periodEvidence === 'clock')
        assert(
          o.arrivalTime !== null &&
            guide.periodFromTime(o.arrivalTime) === o.period,
          at + ': clock bucket mismatch'
        );
      language(o.summary, at + '.observation.summary');
      url(o.source?.url, at + '.review.source');
      if (o.source?.licenseUrl) url(o.source.licenseUrl, at + '.license');
      if (o.source?.publishedAt)
        assert(
          isoDate(o.source.publishedAt) &&
            o.source.publishedAt <= data.checkedAt,
          at + ': publication date'
        );
      if (o.visitedAt)
        assert(
          o.visitedAt <= data.checkedAt.slice(0, o.visitedAt.length),
          at + ': future visit rejected'
        );
      assert(o.source?.title?.trim(), at + ': review title');
      assert(o.exactBranch === true, at + ': exact branch evidence required');
      assert(
        typeof o.branchEvidence === 'string' && o.branchEvidence.trim(),
        at + ': branch grounding'
      );
    }
  }
  return data;
}
export async function buildVenueInfo() {
  const data = JSON.parse(
    await fs.readFile(new URL('restaurant-info.json', root), 'utf8')
  );
  const catalog = JSON.parse(
    await fs.readFile(new URL('real-restaurants.json', root), 'utf8')
  );
  validateVenueInfo(data, catalog);
  const payload = JSON.stringify(data)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  const output = new URL('public/venue-info-data.js', root);
  await fs.writeFile(
    new URL('public/venue-info-data.js.tmp', root),
    "'use strict';\nglobalThis.YM_VENUE_INFO = " + payload + ';\n'
  );
  await fs.rename(new URL('public/venue-info-data.js.tmp', root), output);
  console.log(
    'Validated official venue data + ' +
      Object.values(data.stores).reduce(
        (n, s) => n + s.waiting.observations.length,
        0
      ) +
      ' factual historical reports.'
  );
  return data;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await buildVenueInfo();

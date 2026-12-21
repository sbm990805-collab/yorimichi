'use strict';
(() => {
  const periods = Object.freeze(['morning', 'lunch', 'afternoon', 'dinner', 'late']);
  const days = new Set(['weekday', 'weekend', 'holiday']);
  const periodFromTime = (time) => {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time || '')) return 'unknown';
    const hour = Number(time.slice(0, 2));
    return hour < 6 || hour >= 21
      ? 'late'
      : hour < 11
        ? 'morning'
        : hour < 14
          ? 'lunch'
          : hour < 17
            ? 'afternoon'
            : 'dinner';
  };
  const dayTypeFromDate = (date, holiday = false) => {
    if (holiday) return 'holiday';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return 'unknown';
    const d = new Date(date + 'T00:00:00Z');
    if (!Number.isFinite(d.valueOf()) || d.toISOString().slice(0, 10) !== date) return 'unknown';
    return [0, 6].includes(d.getUTCDay()) ? 'weekend' : 'weekday';
  };
  const localDate = (date) => new Date(new Date(date).valueOf() + 9 * 60 * 60 * 1000);
  const dayTypeAt = (date = new Date()) => {
    const d = localDate(date);
    return !Number.isFinite(d.valueOf())
      ? 'unknown'
      : [0, 6].includes(d.getUTCDay())
        ? 'weekend'
        : 'weekday';
  };
  const periodAt = (date = new Date()) => {
    const d = localDate(date);
    return !Number.isFinite(d.valueOf())
      ? 'unknown'
      : periodFromTime(
          String(d.getUTCHours()).padStart(2, '0') +
            ':' +
            String(d.getUTCMinutes()).padStart(2, '0')
        );
  };
  const usable = (o) =>
    o?.eligible === true &&
    (!o.measure ||
      ['admission', 'seating', 'admission-or-seating', 'clock-derived'].includes(o.measure)) &&
    o.service !== 'takeaway' &&
    o.reservation !== 'reserved' &&
    Number.isSafeInteger(o.waitMin) &&
    o.waitMin >= 0 &&
    (o.waitMax === null || (Number.isSafeInteger(o.waitMax) && o.waitMax >= o.waitMin));
  const waitStats = (info, dayType, period) => {
    const observations =
      days.has(dayType) && periods.includes(period)
        ? (info?.waiting?.observations || []).filter(
            (o) => usable(o) && o.dayType === dayType && o.period === period
          )
        : [];
    const dates = observations
      .map((o) => o.visitedAt)
      .filter((d) => /^\d{4}(?:-\d{2})?(?:-\d{2})?$/.test(d || ''))
      .sort();
    const openEnded = observations.some((o) => o.waitMax === null);
    return {
      count: observations.length,
      min: observations.length ? Math.min(...observations.map((o) => o.waitMin)) : null,
      max:
        observations.length && !openEnded ? Math.max(...observations.map((o) => o.waitMax)) : null,
      openEnded,
      approximate: observations.some((o) => o.approximate === true),
      clockDerived: observations.some((o) => o.measure === 'clock-derived'),
      observations,
      from: dates[0] || null,
      to: dates.at(-1) || null,
    };
  };
  const waitLabel = (stats, lang = 'ja') => {
    const l = ['ja', 'ko', 'en'].includes(lang) ? lang : 'ja';
    if (!stats?.count || stats.min === null)
      return { ja: '根拠が不足', ko: '자료 부족', en: 'Insufficient evidence' }[l];
    if (stats.min === 0 && stats.max === 0 && !stats.openEnded)
      return { ja: '待ちなしの報告', ko: '대기 없음 사례', en: 'No wait reported' }[l];
    const n = stats.openEnded
      ? stats.min + '+'
      : stats.min === stats.max
        ? String(stats.min)
        : stats.min + '-' + stats.max;
    const prefix = stats.approximate ? { ja: '約', ko: '약 ', en: 'About ' }[l] : '';
    return (
      prefix +
      n +
      { ja: '分の報告', ko: '분 사례', en: ' min reported' }[l] +
      (stats.clockDerived
        ? { ja: '（記載時刻差）', ko: ' (기재 시각 차이)', en: ' (reported clock interval)' }[l]
        : '')
    );
  };
  const bestWait = (info) => {
    const choices = [];
    for (const dayType of ['weekday', 'weekend'])
      for (const period of periods) {
        const stats = waitStats(info, dayType, period);
        if (stats.count) choices.push({ dayType, period, stats });
      }
    const score = (item) =>
      Math.max(
        ...item.stats.observations.map(
          (o) =>
            Date.parse((o.visitedAt || o.source?.publishedAt || '1970-01-01').padEnd(10, '-01')) ||
            0
        )
      );
    choices.sort(
      (a, b) =>
        score(b) - score(a) || b.stats.count - a.stats.count || a.dayType.localeCompare(b.dayType)
    );
    return choices[0] || null;
  };
  globalThis.YM_VENUE_GUIDE = Object.freeze({
    periods,
    periodFromTime,
    dayTypeFromDate,
    dayTypeAt,
    periodAt,
    waitStats,
    waitLabel,
    bestWait,
  });
})();

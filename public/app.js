'use strict';
(() => {
  const $ = (s, r = document) => r.querySelector(s),
    $$ = (s, r = document) => [...r.querySelectorAll(s)];
  let storageIssue = false;
  const unreadableKeys = new Set();
  function flagStorageIssue(key) { storageIssue = true; if (key) unreadableKeys.add(key); setTimeout(showStorageWarning, 0); }
  function showStorageWarning() { const el = document.querySelector('#storage-warning'); if (el) { el.hidden = !storageIssue; el.textContent = storageIssue ? t('storageFailure') : ''; } }
  const read = (k, f) => {
      try {
        return JSON.parse(localStorage.getItem(k)) ?? f;
      } catch {
        flagStorageIssue(k);
        return f;
      }
    },
    save = (k, v) => {
      if (unreadableKeys.has(k)) { flagStorageIssue(); return false; }
      try {
        localStorage.setItem(k, JSON.stringify(v));
        return true;
      } catch { flagStorageIssue(); return false; }
    };
  // randomUUID is unavailable on plain-HTTP LAN origins. getRandomValues still works there.
  const requestKey = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
  let lang = read('ym-lang', 'ja');
  if (!['ja', 'ko', 'en'].includes(lang)) lang = 'ja';
  let data = null,
    mine = { entries: [], activeEntry: null },
    session = null,
    queue = null,
    routeToken = 0,
    connected = false,
    busy = false,
    timer,
    refreshBusy = false,
    refreshAgain = false,
    joinKey = null,
    callKey = null,
    modalKind = null,
    qrStore = null,
    discoveryMode = 'real';
  const discovery = window.YM_DISCOVERY;
  let drawRecords = read('ym-food-draw-v1', {});
  if (
    !drawRecords ||
    Array.isArray(drawRecords) ||
    typeof drawRecords !== 'object'
  )
    drawRecords = {};
  let drawJob = null,
    drawGeneration = 0,
    lastDrawElement = null,
    lastDrawSignature = '';
  function cancelDraw() {
    if (drawJob) clearTimeout(drawJob.timer);
    drawJob = null;
    drawGeneration++;
  }
  const discoveryView = read('ym-discovery-view', {});
  // Public discovery never falls back to the preserved fictional queue catalog.
  save('ym-discovery-view', {
    mode: 'real',
    city: typeof discoveryView?.city === 'string' ? discoveryView.city : '',
  });
  let savedDiscoveryView = '';
  const discoveryDraft = window.YM_PERSONAL.restoreFilters(location.search,
    read('ym-discovery-filters-v1', {city:discoveryView?.city || ''}));
  let favorites = read('ym-favorites', []);
  try{favorites=window.YM_PERSONAL.favoriteIds(favorites);}catch{flagStorageIssue('ym-favorites');favorites=[];}
  const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(
      location.hostname
    ),
    index = () => ({ ja: 0, ko: 1, en: 2 })[lang];
  const t = (k) => window.YM_TEXT[k]?.[index()] || k,
    tr = (o) => (typeof o === 'object' ? o?.[lang] || o?.ja || '' : o || ''),
    esc = (v) =>
      String(v ?? '').replace(
        /[&<>"']/g,
        (c) =>
          ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;',
          })[c]
      );
  const icon = (name = 'arrow') => {
    const p = {
      arrow: 'M5 12h14m-6-6 6 6-6 6',
      search: 'm20 20-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
      heart:
        'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z',
      clock: 'M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
      pin: 'M12 22s8-7 8-13a8 8 0 0 0-16 0c0 6 8 13 8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
      qr: 'M3 3h6v6H3zm12 0h6v6h-6zM3 15h6v6H3zm12 0h3v3h3v3h-6zm6-3v3m-9-3h3',
      close: 'm6 6 12 12M6 18 18 6',
      check: 'm5 12 4 4L19 6',
      cup: 'M4 7h13v8a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 8h2a3 3 0 0 1 0 6h-2M8 2v2m5-2v2',
      bowl: 'M3 11h18a9 9 0 0 1-18 0ZM5 21h14M8 3v4m4-5v5m4-4v4',
    };
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${name === 'dot' ? '<circle cx="12" cy="12" r="3"/>' : `<path d="${p[name] || p.arrow}"/>`}</svg>`;
  };
  const date = (v) =>
    v
      ? new Intl.DateTimeFormat(
          lang === 'ja' ? 'ja-JP' : lang === 'ko' ? 'ko-KR' : 'en-GB',
          {
            timeZone: 'Asia/Tokyo',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }
        ).format(v)
      : '–';
  const range = (e) => `${e?.min ?? 0}–${e?.max ?? 0} ${t('minutes')}`,
    store = (id) =>
      [...(data?.stores || []), ...(data?.catalog || [])].find(
        (s) => s.id === id
      ),
    active = (e) => ['waiting', 'called'].includes(e.state);
  const real = (s) => s?.kind === 'real' || s?.queueEnabled === false;
  const nameText = (s) =>
    s?.name
      ? tr(s.name) + (lang !== 'ja' && s.name.ja ? ' (' + s.name.ja + ')' : '')
      : '';
  const nameHTML = (s) =>
    s?.name
      ? esc(tr(s.name)) +
        (lang !== 'ja' && s.name.ja
          ? ' <span class="ja-name">(' + esc(s.name.ja) + ')</span>'
          : '')
      : '';
  const taxonomy = () =>
    Array.isArray(data?.categories) && data.categories.length
      ? data.categories
      : [
          'ramen',
          'sukiyaki',
          'okonomiyaki',
          'donburi',
          'sushi',
          'yakiniku',
          'udon',
          'soba',
          'tonkatsu',
          'teishoku',
          'curry',
          'cafe',
        ].map((id) => ({
          id,
          name: {
            ja: window.YM_TEXT[id]?.[0] || id,
            ko: window.YM_TEXT[id]?.[1] || id,
            en: window.YM_TEXT[id]?.[2] || id,
          },
        }));
  const directoryTaxonomy = () => {
    const editorial = Array.isArray(window.YM_DIRECTORY_CATEGORIES)
      ? window.YM_DIRECTORY_CATEGORIES
      : Array.isArray(data?.directoryCategories)
        ? data.directoryCategories
        : taxonomy();
    const normalize = (v) =>
      String(v || '')
        .normalize('NFKC')
        .trim()
        .toLocaleLowerCase();
    return [
      ...editorial,
      ...taxonomy().filter(
        (c) =>
          !editorial.some(
            (e) =>
              e.id === c.id ||
              ['ja', 'ko', 'en'].some(
                (l) => normalize(e.name[l]) === normalize(c.name[l])
              )
          )
      ),
    ];
  };
  const categoryIds = (s) =>
    s.categoryIds?.length ? s.categoryIds : [s.category].filter(Boolean);
  const categoryName = (id) =>
    tr(
      (
        directoryTaxonomy().find((c) => c.id === id) ||
        taxonomy().find((c) => c.id === id)
      )?.name
    ) || t(id);
  const categoryChips = (s) =>
    categoryIds(s)
      .map(
        (id) =>
          '<span class="cuisine-chip">' + esc(categoryName(id)) + '</span>'
      )
      .join('');
  const directoryMode = () => true;
  const discoveryRows = () =>
    Array.isArray(data?.catalog) ? data.catalog.filter(real) : [];
  const safeLink = (url) => {
    try {
      const u = new URL(url);
      return ['http:', 'https:'].includes(u.protocol) ? esc(u.href) : '#';
    } catch {
      return '#';
    }
  };
  const external = (url, text, cls = '') =>
    '<a class="' +
    cls +
    '" href="' +
    safeLink(url) +
    '" target="_blank" rel="noopener noreferrer">' +
    text +
    '</a>';
  const sourceDate = (s) => {
    if (!s.source?.checkedAt) return '';
    const d = new Date(s.source.checkedAt);
    return Number.isNaN(d.valueOf())
      ? esc(s.source.checkedAt)
      : new Intl.DateTimeFormat(
          lang === 'ja' ? 'ja-JP' : lang === 'ko' ? 'ko-KR' : 'en-GB',
          {
            timeZone: 'Asia/Tokyo',
          }
        ).format(d);
  };
  // Venue metadata is editorial reference data, never a live queue or prediction.
  const venueInfo = (s) =>
    window.YM_VENUE_INFO?.stores?.[s.id] || s.venueInfo || null;
  const waitPeriods = ['morning', 'lunch', 'afternoon', 'dinner', 'late'];
  const waitDays = ['weekday', 'weekend'];
  const usableSource = (o) => {
    try {
      return ['http:', 'https:'].includes(new URL(o?.source?.url).protocol);
    } catch {
      return false;
    }
  };
  const validWait = (o) =>
    Number.isFinite(o?.waitMin) &&
    o.waitMin >= 0 &&
    (o.waitMax === null ||
      (Number.isFinite(o.waitMax) && o.waitMax >= o.waitMin));
  const bucketEligible = (o) =>
    o?.eligible === true &&
    waitDays.includes(o.dayType) &&
    waitPeriods.includes(o.period) &&
    o.reservation !== 'reserved' &&
    o.service !== 'takeaway' &&
    usableSource(o) &&
    validWait(o);
  const referenceInfo = (info) => ({
    ...info,
    waiting: {
      ...info?.waiting,
      observations: (Array.isArray(info?.waiting?.observations)
        ? info.waiting.observations
        : []
      ).filter((o) => usableSource(o) && validWait(o)),
    },
  });
  const emptyStats = () => ({
    count: 0,
    min: null,
    max: null,
    openEnded: false,
    observations: [],
    from: null,
    to: null,
  });
  const historicalStats = (info, dayType, period) =>
    window.YM_VENUE_GUIDE?.waitStats?.(referenceInfo(info), dayType, period) ||
    emptyStats();
  const historicalLabel = (stats) =>
    stats?.count
      ? window.YM_VENUE_GUIDE?.waitLabel?.(stats, lang) ||
        t('insufficientReports')
      : t('insufficientReports');
  const reportCount = (n) => n + ' ' + t(n === 1 ? 'oneReport' : 'reportCount');
  const reportDates = (stats) => {
    const dates = [stats?.from, stats?.to].filter(Boolean).map(String);
    const unknownVisit = (stats?.observations || []).some((o) => !o.visitedAt);
    if (dates.length)
      return (
        [...new Set(dates)].map(esc).join(' / ') +
        (unknownVisit ? ' / ' + t('visitUnknown') : '')
      );
    const published = [
      ...new Set(
        (stats?.observations || [])
          .map((o) => o.source?.publishedAt)
          .filter((v) => /^\d{4}(?:-\d{2})?(?:-\d{2})?$/.test(v || ''))
      ),
    ].sort();
    return (
      t('visitUnknown') +
      (published.length
        ? ' · ' + t('publishDate') + ' ' + published.map(esc).join(' / ')
        : '')
    );
  };
  function venueCardInfo(s) {
    const info = venueInfo(s),
      op = info?.operations;
    const actual = window.YM_VENUE_GUIDE?.bestWait?.(referenceInfo(info));
    const quoted = referenceInfo(info).waiting.observations.find(
      (o) =>
        o.measure === 'staff-estimate' &&
        waitDays.includes(o.dayType) &&
        waitPeriods.includes(o.period)
    );
    const best =
      actual ||
      (quoted
        ? {
            dayType: quoted.dayType,
            period: quoted.period,
            stats: {
              count: 1,
              min: quoted.waitMin,
              max: quoted.waitMax,
              openEnded: quoted.waitMax === null,
              observations: [quoted],
              from: quoted.visitedAt,
              to: quoted.visitedAt,
            },
            quote: true,
          }
        : null);
    return (
      '<dl class="card-operations"><div><dt>' +
      t('businessHours') +
      '</dt><dd>' +
      esc(tr(op?.hoursText) || t('notConfirmed')) +
      '</dd></div><div><dt>' +
      t('closedDays') +
      '</dt><dd>' +
      esc(tr(op?.closedText) || t('notConfirmed')) +
      '</dd></div></dl>' +
      '<div class="historical-teaser"><span class="reference-label">' +
      t('historicalReports') +
      '</span>' +
      (best?.stats?.count
        ? '<p>' +
          t('day_' + best.dayType) +
          ' · ' +
          t('period_' + best.period) +
          '</p><strong>' +
          (best.quote ? t('quotedTime') + ' · ' : '') +
          esc(historicalLabel(best.stats)) +
          '</strong><small>' +
          reportCount(best.stats.count) +
          ' · ' +
          reportDates(best.stats) +
          (best.quote ? '<br>' + t('quoteNotMeasured') : '') +
          '</small>'
        : '<p class="muted">' + t('insufficientReports') + '</p>') +
      '</div>'
    );
  }
  function operationsPanel(s) {
    const op = venueInfo(s)?.operations;
    const row = (label, value) =>
      '<div><dt>' +
      t(label) +
      '</dt><dd>' +
      esc(tr(value) || t('notConfirmed')) +
      '</dd></div>';
    const sources = (Array.isArray(op?.sources) ? op.sources : [])
      .map(
        (source) =>
          '<li>' +
          external(source.url, esc(source.title || t('informationSource'))) +
          (source.checkedAt
            ? '<span>' +
              t('sourceChecked') +
              ': ' +
              esc(source.checkedAt) +
              '</span>'
            : '') +
          '</li>'
      )
      .join('');
    return (
      '<section class="section operations-panel" aria-labelledby="operations-title"><h2 id="operations-title">' +
      t(s.officialUrl ? 'officialHours' : 'referenceHours') +
      '</h2><dl class="details">' +
      row('businessHours', op?.hoursText) +
      row('closedDays', op?.closedText) +
      (op?.lastOrderText ? row('lastOrder', op.lastOrderText) : '') +
      (op?.noticeText ? row('operationNotice', op.noticeText) : '') +
      '</dl><p class="muted small">' +
      t('sourceChecked') +
      ': ' +
      esc(op?.verifiedAt || t('notConfirmed')) +
      '</p>' +
      (sources
        ? '<ul class="venue-sources">' + sources + '</ul>'
        : '<p class="muted small">' + t('officialSourceMissing') + '</p>') +
      '<p class="muted small">' +
      t(s.officialUrl ? 'officialCheckNote' : 'referenceCheckNote') +
      '</p></section>'
    );
  }
  function observationHTML(o) {
    const label = (prefix, value, choices) =>
      t(prefix + (choices.includes(value) ? value : 'unknown'));
    const labels = [
      label('measure_', o.measure, [
        'admission',
        'seating',
        'admission-or-seating',
        'staff-estimate',
        'pre-opening',
        'clock-derived',
      ]),
      label('day_', o.dayType, [...waitDays, 'holiday']),
      label('period_', o.period, waitPeriods),
      label('service_', o.service, ['dine-in', 'takeaway']),
      label('reservation_', o.reservation, ['walk-in', 'reserved']),
    ];
    const stats = validWait(o)
      ? {
          count: 1,
          min: o.waitMin,
          max: o.waitMax,
          openEnded: o.waitMax === null,
          observations: [o],
          approximate: o.approximate === true,
        }
      : emptyStats();
    return (
      '<li class="report-item"><div class="report-heading"><strong>' +
      esc(historicalLabel(stats)) +
      '</strong><span>' +
      t('singleReport') +
      '</span></div><p class="report-conditions">' +
      labels.map(esc).join(' · ') +
      '</p><p>' +
      esc(tr(o.summary)) +
      '</p><dl class="report-dates"><div><dt>' +
      t('visitDate') +
      '</dt><dd>' +
      esc(o.visitedAt || t('visitUnknown')) +
      (o.datePrecision !== 'day'
        ? ' (' +
          t(
            'precision_' +
              (['month', 'year'].includes(o.datePrecision)
                ? o.datePrecision
                : 'unknown')
          ) +
          ')'
        : '') +
      '</dd></div><div><dt>' +
      t('arrivalTime') +
      '</dt><dd>' +
      esc(o.arrivalTime || t('notReported')) +
      (o.arrivalTime ? ' JST' : '') +
      '</dd></div><div><dt>' +
      t('publishDate') +
      '</dt><dd>' +
      esc(o.source?.publishedAt || t('notReported')) +
      '</dd></div></dl>' +
      (usableSource(o)
        ? external(
            o.source.url,
            esc(o.source.title || t('reportSource')),
            'report-source'
          )
        : '<p class="muted small">' + t('sourceMissing') + '</p>') +
      (o.source?.author
        ? '<p class="report-credit">' +
          t('writtenBy') +
          ': ' +
          esc(o.source.author) +
          '</p>'
        : '') +
      (o.source?.license && o.source?.licenseUrl
        ? '<p class="report-credit">' +
          external(
            o.source.licenseUrl,
            esc(o.source.license),
            'report-source'
          ) +
          ' · ' +
          t('factsSummarized') +
          '</p>'
        : '') +
      '</li>'
    );
  }
  function waitingPanel(s) {
    const info = venueInfo(s),
      waiting = info?.waiting;
    const observations = Array.isArray(waiting?.observations)
      ? waiting.observations
      : [];
    const supported = observations.filter(bucketEligible),
      anecdotes = observations.filter((o) => !bucketEligible(o));
    const supportedPeriods = waitPeriods.filter((period) =>
      waitDays.some((day) => historicalStats(info, day, period).count)
    );
    const periods = supportedPeriods
      .map(
        (period) =>
          '<section class="wait-period"><h3>' +
          t('period_' + period) +
          '</h3>' +
          waitDays
            .map((day) => {
              const stats = historicalStats(info, day, period);
              return (
                '<div class="wait-cell' +
                (stats.count ? ' supported' : '') +
                '"><h4>' +
                t('day_' + day) +
                '</h4><strong>' +
                esc(historicalLabel(stats)) +
                '</strong>' +
                (stats.count
                  ? '<small>' +
                    reportCount(stats.count) +
                    ' · ' +
                    reportDates(stats) +
                    '</small>'
                  : '<small>' + t('noMatchingReports') + '</small>') +
                '</div>'
              );
            })
            .join('') +
          '</section>'
      )
      .join('');
    const reports = (rows, title, note) =>
      rows.length
        ? '<details class="report-details" open><summary>' +
          t(title) +
          ' (' +
          rows.length +
          ')</summary>' +
          (note ? '<p class="muted small">' + t(note) + '</p>' : '') +
          '<ol class="report-list">' +
          rows.map(observationHTML).join('') +
          '</ol></details>'
        : '';
    return (
      '<section class="historical-panel section" aria-labelledby="historical-title"><div class="historical-heading"><div><span class="reference-label">' +
      t('historicalReports') +
      '</span><h2 id="historical-title">' +
      t('waitComparison') +
      '</h2></div><span class="muted small">' +
      t('sourceChecked') +
      ': ' +
      esc(waiting?.checkedAt || t('notConfirmed')) +
      '</span></div><p class="historical-caution">' +
      t('historicalCaution') +
      '</p>' +
      (tr(waiting?.note)
        ? '<p class="muted small">' + esc(tr(waiting.note)) + '</p>'
        : '') +
      (!supported.length
        ? '<p class="insufficient-notice">' + t('insufficientReports') + '</p>'
        : '') +
      (periods ? '<div class="wait-comparison">' + periods + '</div>' : '') +
      '<p class="muted small">' +
      t('unlistedPeriods') +
      '</p><p class="muted small">' +
      t('historicalConditions') +
      '</p>' +
      reports(supported, 'reportSources', '') +
      reports(anecdotes, 'otherAnecdotes', 'anecdoteNote') +
      '</section>'
    );
  }
  function selectionPanel(s) {
    const selection = s.notability;
    if (
      !selection?.reason ||
      !Array.isArray(selection.sources) ||
      !selection.sources.length
    )
      return '';
    return (
      '<section class="section selection-note"><h2>' +
      t('selectionReference') +
      '</h2><p>' +
      esc(tr(selection.reason)) +
      '</p><ul class="source-list">' +
      selection.sources
        .map(
          (source) =>
            '<li>' +
            external(source.url, esc(source.title)) +
            '<small>' +
            t('sourceChecked') +
            ' ' +
            esc(source.checkedAt || s.source?.checkedAt || '') +
            '</small></li>'
        )
        .join('') +
      '</ul></section>'
    );
  }
  const mapsPhotoLink = (s, cls = 'text-link') => {
    const url = window.YM_ACTIONS.mapsSearchUrl(s);
    return url ? external(url, t('mapsPhotos') + icon() + '<span class="sr-only"> · ' + esc(nameText(s)) + '</span>', cls) : '';
  };
  function photo(s, detail = false) {
    const p =
      real(s) && s.photo && /^\/media\/[a-zA-Z0-9_./%-]+$/.test(s.photo.url)
        ? s.photo
        : null;
    if (!p)
      return (
        '<div class="photo-placeholder">' + (real(s) ? '<div class="placeholder-mark">' + icon(s.category === 'cafe' ? 'cup' : 'bowl') + '</div>' : '') + '<span>' +
        t(real(s) ? 'photoUnavailable' : 'sampleShop') +
        '</span><small>' +
        (real(s) ? esc(categoryName(s.category)) : t('samplePhotoNote')) +
        '</small>' + (real(s) && !detail ? mapsPhotoLink(s, 'photo-search-link') : '') + '</div>'
      );
    return (
      '<figure class="venue-photo' +
      (detail ? ' detail-photo' : '') +
      '"><img src="' +
      esc(p.url) +
      '" alt="' +
      esc(tr(p.alt) || nameText(s)) +
      '" ' +
      (detail ? 'fetchpriority="high"' : 'loading="lazy"') +
      ' decoding="async"></figure>'
    );
  }
  function note(key, cls = 'notice') {
    return `<div class="${cls}">${icon('clock')}<p>${t(key)}</p></div>`;
  }
  function toast(msg) {
    $('#toast').textContent = msg;
    $('#toast').classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => $('#toast').classList.remove('show'), 4500);
  }
  function errorText(e) {
    return e.code === 'network'
      ? t('network')
      : window.YM_ERRORS[e.code]?.[index()] || t('network');
  }
  // The generated directory is served statically so editorial updates do not interrupt queues.
  function currentCatalog(bootstrap) {
    return Array.isArray(window.YM_CATALOG)
      ? { ...bootstrap, catalog: window.YM_CATALOG }
      : bootstrap;
  }
  async function api(url, body, method) {
    let r;
    try {
      r = await fetch(url, {
        method: method || (body ? 'POST' : 'GET'),
        credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw { code: 'network' };
    }
    let j;
    try {
      j = await r.json();
    } catch {
      throw { code: 'server_error' };
    }
    if (!r.ok) throw { code: j.error || 'server_error' };
    return j;
  }
  function shell() {
    document.documentElement.lang = lang;
    $('.skip').textContent = t('skip');
    $('#header').innerHTML =
      `<div class="shell nav"><a class="wordmark" href="/"><i class="brand-symbol" aria-hidden="true">${icon('bowl')}</i>よりみち<span>YORIMICHI</span></a><a class="install-entry button quiet" href="/#install">${t('installShort')}</a><nav aria-label="${t('navigation')}"><a href="/" data-nav="/">${t('discover')}</a><a href="/guide" data-nav="/guide">${t('guide')}</a><a href="/#saved" data-nav="/#saved">${t('myPlaces')}</a><a href="/#compare" data-nav="/#compare">${t('comparePlaces')}</a></nav><label class="language"><span class="sr-only">${t('language')}</span><select id="language"><option value="ja" ${lang === 'ja' ? 'selected' : ''}>日本語</option><option value="ko" ${lang === 'ko' ? 'selected' : ''}>한국어</option><option value="en" ${lang === 'en' ? 'selected' : ''}>English</option></select></label></div>`;
    $('#footer').innerHTML =
      `<div class="shell footer-inner"><div><b>よりみち</b><p>${t('footer')}</p><small>${t('directoryFooter')}</small></div><div class="footer-links"><a href="/guide">${t('guide')}</a><a href="/credits.html?lang=${lang}" data-document>${t('photosLicenses')}</a><a href="/#install">${t('installOffline')}</a><small>YORIMICHI</small></div></div>`;
    connection();
    showStorageWarning();
    setNav();
  }
  function setNav() {
    const navRoute = location.pathname + (['#saved','#compare','#install','#recent','#planner','#reservations','#places','#places-settings'].includes(location.hash) ? location.hash : '');
    $$('[data-nav]').forEach((a) => {
      a.classList.toggle('active', a.dataset.nav === navRoute);
      if (a.dataset.nav === navRoute)
        a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    $('#ticket-dot')?.classList.toggle('dot', !!mine.activeEntry);
  }
  function connection() {
    const el = $('#connection');
    el.className = connected ? 'connection live' : 'connection disconnected';
    el.innerHTML = `<div class="shell"><span class="status-dot"></span>${t(navigator.onLine === false ? 'deviceOffline' : document.hidden ? 'hidden' : connected ? 'informationUpdated' : 'publicOnlyConnection')}<span class="connection-demo">${t('connectionScope')}</span></div>`;
  }
  function drawContext() {
    const mode = directoryMode() ? 'real' : 'sample',
      city = $('#city')?.value ?? discoveryDraft.city,
      day = discovery.dayKey(),
      key = day + '|' + mode + '|' + (city || 'all'),
      pool = discovery.buildPool(discoveryRows(), directoryTaxonomy(), {
        city,
        mode,
      });
    return { mode, city, day, key, pool };
  }
  function storedChoice(context) {
    return (
      context.pool.find(
        (c) => c.categoryId === drawRecords[context.key]?.categoryId
      ) || null
    );
  }
  function foodDraw() {
    return (
      '<section id="food-draw" class="food-draw" aria-labelledby="draw-title"><div class="draw-intro"><div class="draw-kicker"><span class="random-label">' +
      t('drawRandom') +
      '</span><span>' +
      t('drawDaily') +
      '</span></div><h2 id="draw-title">' +
      t('drawTitle') +
      '</h2><p class="draw-subtitle">' +
      t('drawSubtitle') +
      '</p><div id="draw-context" class="draw-context"></div><p class="draw-rule">' +
      t('drawRule') +
      '</p></div><div class="draw-stage"><div id="draw-ticket" class="draw-ticket" role="status" aria-live="polite" aria-atomic="true"></div><div class="draw-actions"><button type="button" id="draw-button" class="button draw-primary" data-action="food-draw"></button><button type="button" id="draw-matches" class="button draw-secondary" data-action="food-matches" hidden>' +
      t('drawView') +
      icon() +
      '</button></div><p id="draw-limit" class="draw-limit"></p></div><p class="draw-disclaimer">' +
      t('drawDisclaimer') +
      '</p></section>'
    );
  }
  function renderFoodDraw() {
    const element = $('#food-draw');
    if (!element) return;
    const context = drawContext();
    if (drawJob && drawJob.key !== context.key) cancelDraw();
    const result = storedChoice(context),
      drawing = !!drawJob;
    const signature = JSON.stringify([
      lang,
      context.key,
      context.pool,
      result?.categoryId,
      drawing,
    ]);
    if (element === lastDrawElement && signature === lastDrawSignature) return;
    lastDrawElement = element;
    lastDrawSignature = signature;
    $('#draw-context').innerHTML =
      '<span>' +
      icon('pin') +
      esc(context.city ? t(context.city) : t('allRegions')) +
      '</span><span>' +
      t(context.mode === 'real' ? 'realDirectory' : 'sampleShop') +
      '</span><span>' +
      context.pool.length +
      ' ' +
      t('drawCuisineCount') +
      '</span>';
    element.classList.toggle('is-drawing', drawing);
    element.classList.toggle('has-result', !!result && !drawing);
    const ticket = $('#draw-ticket');
    ticket.setAttribute('aria-busy', String(drawing));
    ticket.innerHTML = drawing
      ? '<span class="ticket-label">' +
        t('drawDrawing') +
        '</span><span class="ticket-fold" aria-hidden="true"></span><strong>' +
        t('drawPatience') +
        '</strong>'
      : result
        ? '<span class="ticket-label">' +
          t('drawResult') +
          '</span><strong class="draw-cuisine">' +
          esc(tr(result.name)) +
          '</strong>' +
          (lang !== 'ja'
            ? '<span class="draw-ja" lang="ja">' +
              esc(result.name.ja) +
              '</span>'
            : '') +
          '<span class="draw-match-count">' +
          esc(context.city ? t(context.city) : t('allRegions')) +
          ' · ' +
          result.storeCount +
          ' ' +
          t(result.storeCount === 1 ? 'drawOneMatch' : 'drawMatchCount') +
          '</span>'
        : '<span class="ticket-label">' +
          t('drawTicketLabel') +
          '</span><span class="ticket-fold" aria-hidden="true"></span><strong>' +
          t(context.pool.length ? 'drawReady' : 'drawEmpty') +
          '</strong>';
    const button = $('#draw-button');
    button.textContent = t(
      drawing ? 'drawDrawing' : result ? 'drawAgain' : 'drawStart'
    );
    button.disabled =
      drawing ||
      !context.pool.length ||
      (!!result && context.pool.length === 1);
    $('#draw-matches').hidden = !result || drawing;
    $('#draw-limit').textContent = t(
      !context.pool.length
        ? 'drawEmptyHelp'
        : context.pool.length === 1
          ? 'drawOnlyChoice'
          : 'drawFair'
    );
  }
  function startFoodDraw() {
    const context = drawContext(),
      prior = storedChoice(context);
    if (drawJob || !context.pool.length || (prior && context.pool.length === 1))
      return;
    const generation = ++drawGeneration,
      token = routeToken;
    drawJob = { key: context.key, timer: null };
    renderFoodDraw();
    const reveal = () => {
      if (
        !drawJob ||
        generation !== drawGeneration ||
        token !== routeToken ||
        location.pathname !== '/'
      )
        return;
      const current = drawContext();
      if (current.key !== context.key) {
        cancelDraw();
        renderFoodDraw();
        return;
      }
      const choice = discovery.draw(current.pool, prior?.categoryId);
      cancelDraw();
      if (choice) {
        drawRecords[current.key] = { categoryId: choice.categoryId };
        const keys = Object.keys(drawRecords).sort().reverse().slice(0, 36);
        drawRecords = Object.fromEntries(
          keys.map((key) => [key, drawRecords[key]])
        );
        save('ym-food-draw-v1', drawRecords);
      }
      renderFoodDraw();
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) reveal();
    else drawJob.timer = setTimeout(reveal, 950);
  }
  function viewFoodMatches() {
    if (drawJob) return;
    const context = drawContext(),
      choice = storedChoice(context);
    if (!choice) {
      renderFoodDraw();
      return;
    }
    $('#search').value = '';
    $('#fav-only').checked = false;
    $('#open-only').checked = context.mode === 'sample';
    $('#sort').value = 'default';
    $('#category').value = choice.categoryId;
    cards();
    const results = $('#result-heading');
    results.focus({ preventScroll: true });
    results.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
    });
  }
  function syncDiscoveryOptions() {
    if (!$('#category')) return;
    const cats = directoryTaxonomy(),
      catKey = JSON.stringify(cats.map((c) => [c.id, tr(c.name)]));
    const cat = $('#category');
    if (cat.dataset.options !== catKey) {
      const value = cat.value || discoveryDraft.category;
      cat.innerHTML =
        '<option value="">' +
        t('allCategories') +
        '</option>' +
        cats
          .map(
            (c) =>
              '<option value="' +
              esc(c.id) +
              '">' +
              esc(tr(c.name)) +
              '</option>'
          )
          .join('');
      cat.value = cats.some((c) => c.id === value) ? value : '';
      cat.dataset.options = catKey;
    }
    const regionCounts = discovery.regions(discoveryRows());
    const cities = regionCounts.map((r) => r.id);
    const cityKey = cities.join('|') + lang,
      city = $('#city');
    if (city.dataset.options !== cityKey) {
      const value = city.value || discoveryDraft.city;
      city.innerHTML =
        '<option value="">' +
        t('allCities') +
        '</option>' +
        cities
          .map(
            (id) =>
              '<option value="' + esc(id) + '">' + esc(t(id)) + '</option>'
          )
          .join('');
      city.value = cities.includes(value) ? value : '';
      city.dataset.options = cityKey;
    }
    const cuisineCounts = discovery.cuisineCounts(
      discoveryRows(),
      cats,
      city.value
    );
    const rail = $('#category-rail');
    const railKey = JSON.stringify([catKey, city.value, cuisineCounts]);
    if (rail.dataset.options !== railKey) {
      rail.innerHTML = [
        { id: '', name: t('allCategories'), count: cuisineCounts.total },
        ...cats.map((c) => ({
          id: c.id,
          name: tr(c.name),
          count: cuisineCounts.counts[c.id] || 0,
        })),
      ]
        .map(
          (c) =>
            '<button type="button" data-category="' +
            esc(c.id) +
            '"><span>' +
            esc(c.name) +
            '</span><span class="category-count">' +
            c.count +
            '</span></button>'
        )
        .join('');
      rail.dataset.options = railKey;
    }
    const regionNav = $('#region-nav');
    const regionKey = JSON.stringify([lang, regionCounts]);
    if (regionNav.dataset.options !== regionKey) {
      regionNav.innerHTML = [
        { id: '', count: discoveryRows().length },
        ...regionCounts,
      ]
        .map(
          (r) =>
            '<button type="button" data-region="' +
            esc(r.id) +
            '"><span>' +
            esc(r.id ? t(r.id) : t('allRegions')) +
            '</span><span class="region-count">' +
            r.count +
            '</span></button>'
        )
        .join('');
      regionNav.dataset.options = regionKey;
    }
    const isDirectory = directoryMode();
    $('#open-only').disabled = isDirectory;
    $('#open-filter').hidden = isDirectory;
    const short = $('#sort option[value="short"]');
    if (short) short.disabled = isDirectory;
    if (isDirectory && $('#sort').value === 'short')
      $('#sort').value = 'default';
    $('#sort-note').hidden = !isDirectory;
    $('#catalog-note').textContent = t('directoryNote');
  }
  let lastCardsElement = null;
  let lastCardsSignature = '';
  let regionLimits = Object.create(null), pageFilterKey = '';
  function cards(pushHistory = false) {
    const el = $('#store-list');
    if (!el) return;
    syncDiscoveryOptions();
    const q = window.YM_PERSONAL.normalizeSearch($('#search')?.value || ''),
      city = $('#city').value,
      cat = $('#category').value,
      open = !directoryMode() && $('#open-only').checked,
      fav = $('#fav-only').checked,
      booking = $('#booking')?.value || '',
      sort = $('#sort').value;
    Object.assign(discoveryDraft, {
      search: $('#search').value,
      city,
      category: cat,
      open: $('#open-only').checked,
      favorites: fav,
      sort,
      booking,
    });
    const filterState = window.YM_PERSONAL.cleanFilters(discoveryDraft);
    const nextPageKey = JSON.stringify(filterState);
    if (pageFilterKey !== nextPageKey) { regionLimits = Object.create(null); pageFilterKey = nextPageKey; }
    window.YM_ACTIONS.refreshFilterLink();
    save('ym-discovery-filters-v1', filterState);
    const filterUrl = window.YM_PERSONAL.filterUrl(filterState);
    if (location.pathname === '/' && !['#saved','#compare','#install','#recent','#planner','#reservations','#places','#places-settings'].includes(location.hash) && location.pathname + location.search !== filterUrl)
      history[pushHistory ? 'pushState' : 'replaceState']({}, '', filterUrl);
    const discoveryViewKey = JSON.stringify({ mode: discoveryMode, city });
    if (discoveryViewKey !== savedDiscoveryView) {
      savedDiscoveryView = discoveryViewKey;
      save('ym-discovery-view', { mode: discoveryMode, city });
    }
    $$('[data-region]').forEach((b) => {
      b.classList.toggle('selected', b.dataset.region === city);
      b.setAttribute('aria-pressed', String(b.dataset.region === city));
    });
    renderFoodDraw();
    $$('[data-category]').forEach((b) => {
      b.classList.toggle('selected', b.dataset.category === cat);
      b.setAttribute('aria-pressed', String(b.dataset.category === cat));
    });
    let rows = discoveryRows().filter((s) => {
      const words = [
        s.name,
        s.area,
        s.description,
        s.address,
        s.city,
        ...categoryIds(s).map(
          (id) => directoryTaxonomy().find((c) => c.id === id)?.name
        ),
      ]
        .flatMap((x) =>
          typeof x === 'object' && x ? Object.values(x) : [x || '']
        )
        .join(' ')
        .toLocaleLowerCase();
      return (
        (!q || window.YM_PERSONAL.matchesQuery(words, q)) &&
        (!city || s.city === city) &&
        (!cat || categoryIds(s).includes(cat)) &&
        discovery.bookingMatches(window.YM_RESERVATION_POLICIES?.stores?.[s.id]?.method || 'unknown', booking) &&
        (!open || s.accepting) &&
        (!fav || favorites.includes(s.id))
      );
    });
    if (sort === 'short' && !directoryMode())
      rows.sort((a, b) => (a.estimate?.min || 0) - (b.estimate?.min || 0));
    if (sort === 'name')
      rows.sort((a, b) => tr(a.name).localeCompare(tr(b.name), lang));
    $('#result-count').textContent =
      rows.length + ' ' + t(rows.length === 1 ? 'resultOne' : 'results');
    const cardsSignature = JSON.stringify([
      lang,
      city,
      rows,
      favorites,
      window.YM_VENUE_INFO,
      window.YM_NOTEBOOK?.revision(),
      window.YM_COMPARE?.revision(),
      regionLimits,
    ]);
    if (lastCardsElement === el && lastCardsSignature === cardsSignature)
      return;
    lastCardsElement = el;
    lastCardsSignature = cardsSignature;
    const cardMarkup = (s) =>
      '<article class="shop-card" id="venue-card-' + esc(s.id) + '">' +
      photo(s) +
      '<button class="favorite ' +
      (favorites.includes(s.id) ? 'selected' : '') +
      '" data-favorite="' +
      esc(s.id) +
      '" aria-label="' +
      t(favorites.includes(s.id) ? 'unfavorite' : 'favorite') +
      '" aria-pressed="' +
      favorites.includes(s.id) +
      '">' +
      icon('heart') +
      '</button><div class="card-body"><div class="eyebrow">' +
      esc(tr(s.area)) +
      '</div><h3><a href="/s/' +
      encodeURIComponent(s.id) +
      '">' +
      nameHTML(s) +
      '</a></h3><div class="cuisine-chips">' +
      categoryChips(s) +
      '</div><p class="card-desc">' +
      esc(tr(s.description)) +
      '</p>' +
      (real(s)
        ? '<details class="card-facts"><summary>' + t('designCardFacts') + '</summary>' + venueCardInfo(s) + '</details>' +
          '<div class="card-meta"><span class="directory-badge">' +
          t('directoryOnly') +
          '</span><span>' +
          t('unconnected') +
          '</span></div><div class="card-bottom"><small>' +
          t('sourceChecked') +
          ' ' +
          sourceDate(s) +
          '</small><a class="text-link" href="/s/' +
          encodeURIComponent(s.id) +
          '">' +
          t('viewShop') +
          icon() +
          '</a></div>'
        : '<div class="card-meta"><span class="pill ' +
          (s.accepting ? 'open' : '') +
          '">' +
          t(s.accepting ? 'accepting' : 'paused') +
          '</span><span>' +
          s.waitingGroups +
          ' ' +
          t('countUnit') +
          '</span></div><div class="card-bottom"><div><small>' +
          t('wait') +
          '</small><strong>' +
          range(s.estimate) +
          '</strong></div><a class="icon-link" href="/s/' +
          encodeURIComponent(s.id) +
          '" aria-label="' +
          t('viewShop') +
          ' · ' +
          esc(nameText(s)) +
          '">' +
          icon() +
          '</a></div>') +
      (real(s) && s.photo ? '<div class="card-photo-links">' + mapsPhotoLink(s) + '</div>' : '') +
      '<div class="local-card-actions">' + (real(s) ? window.YM_RESERVATIONS.badge(s) + window.YM_NOTEBOOK.card(s) + window.YM_COMPARE.button(s) : '') + '</div></div></article>';
    if (!rows.length) {
      el.innerHTML =
        '<div class="empty"><h3>' +
        t('noResults') +
        '</h3><p>' + t('emptyHint') + '</p><button data-action="reset" class="button secondary">' +
        t('reset') +
        '</button></div>';
    } else {
      el.innerHTML = discovery
        .regions(rows)
        .map((region) => {
          const group = rows.filter((s) => s.city === region.id);
          const limit = regionLimits[region.id] || 6, visible = group.slice(0, limit), next = group[limit];
          return (
            '<section class="region-section" aria-labelledby="region-' +
            esc(region.id) +
            '"><div class="region-heading"><div><span class="eyebrow">' +
            t('regionSection') +
            '</span><h3 id="region-' +
            esc(region.id) +
            '">' +
            esc(t(region.id)) +
            '</h3></div><span>' +
            (next ? t('venuesShown') + ' ' + visible.length + ' / ' : '') + group.length +
            ' ' +
            t(group.length === 1 ? 'resultOne' : 'results') +
            '</span></div><div class="shop-grid">' +
            visible.map(cardMarkup).join('') +
            '</div>' + (next ? '<div class="region-more"><button class="button secondary" type="button" data-more-region="' + esc(region.id) + '" data-next-venue="' + esc(next.id) + '">' + t('showMoreVenues') + ' (+' + Math.min(6, group.length-limit) + ')</button></div>' : '') + '</section>'
          );
        })
        .join('');
    }
  }

  function discoveryHero() {
    const rows = discoveryRows();
    const featured = ['real-ichiran-shibuya', 'real-kyoto-inoda-coffee-main', 'real-kanda-matsuya-main']
      .map(id => rows.find(s => s.id === id && /^\/media\/[a-zA-Z0-9_./%-]+$/.test(s.photo?.url || ''))).filter(Boolean);
    const image = (s, i) => `<a class="hero-place hero-place-${i}" href="/s/${encodeURIComponent(s.id)}">${photo(s, i === 0)}<span class="hero-place-label"><small>${esc(t(s.city))}</small><b>${esc(tr(s.name))}</b>${icon()}</span></a>`;
    return `<section class="journey-hero ${featured.length ? '' : 'without-photos'}" aria-labelledby="journey-title"><div class="hero-copy"><span class="eyebrow hero-eyebrow"><span aria-hidden="true"></span>YORIMICHI · JAPAN FOOD & CITY GUIDE</span><h1 id="journey-title">${t('designTitleLead')}<span>${t('designTitleAccent')}</span></h1><p>${t('discoverySubtitle')}</p><button type="button" class="button primary hero-browse" data-action="explore">${t('designBrowse')}${icon()}</button><dl class="hero-stats"><div><dt>${t('designStoresLabel')}</dt><dd>${rows.length}</dd></div><div><dt>${t('designRegionsLabel')}</dt><dd>${new Set(rows.map(s => s.city)).size}</dd></div><div><dt>${t('designCuisinesLabel')}</dt><dd>${directoryTaxonomy().length}</dd></div></dl></div>${featured.length ? `<div class="hero-gallery">${featured.map(image).join('')}<a class="hero-photo-credit" href="/credits.html?lang=${lang}" data-document>${t('designPhotosNote')}</a></div>` : ''}</section>`;
  }
  function journeyTools() {
    const links = [['/#saved', 'heart', 'myPlaces', 'designSavedNote'], ['/#planner', 'clock', 'designPlannerTitle', 'designPlannerNote'], ['/#reservations', 'check', 'designBookingTitle', 'designBookingNote']];
    return `<section class="journey-tools" aria-label="${t('designToolsTitle')}">${links.map(([href, symbol, title, note]) => `<a class="journey-tool" href="${href}"><span class="journey-tool-icon">${icon(symbol)}</span><span><b>${t(title)}</b><small>${t(note)}</small></span><span class="journey-tool-arrow">${icon()}</span></a>`).join('')}</section>`;
  }
  function discover() {
    directoryMode();
    return discoveryHero() + journeyTools() + `
      <div class="discovery-workbench">
        <section class="regional-discovery" aria-labelledby="region-nav-title">
          <div class="region-nav-heading"><span class="eyebrow">EXPLORE JAPAN</span><h2 id="region-nav-title">${t('regionBrowse')}</h2><p>${t('regionBrowseNote')}</p></div>
          <div id="region-nav" class="region-nav" role="group" aria-label="${t('regionBrowse')}"></div>
        </section>${foodDraw()}
      </div>
      <p id="catalog-note" class="catalog-note"></p>
      <section id="explore" class="section discovery-section">
        <div class="search-section-heading"><span class="eyebrow">FIND YOUR NEXT STOP</span><h2>${t('designSearchTitle')}</h2></div>
        <div class="filters"><label class="search">${icon('search')}<span class="sr-only">${t('search')}</span><input id="search" type="search" maxlength="100" enterkeyhint="search" autocapitalize="off" spellcheck="false" value="${esc(discoveryDraft.search)}" placeholder="${t('search')}"></label><label class="city-select"><span class="sr-only">${t('allCities')}</span><select id="city"></select></label><label class="category-select"><span class="sr-only">${t('allCategories')}</span><select id="category"></select></label><label class="booking-filter"><span class="sr-only">${t('bookingFilter')}</span><select id="booking">${[['','bookingAll'],['online','bookingOnline'],['onsite','bookingOnsite'],['phone','bookingPhone'],['unknown','bookingUnknown']].map(([value,key])=>`<option value="${value}" ${discoveryDraft.booking===value?'selected':''}>${t(key)}</option>`).join('')}</select></label></div>
        <div id="category-rail" class="category-rail" aria-label="${t('allCategories')}"></div>
        <div class="filter-row"><div><span id="result-count" role="status" aria-live="polite" aria-atomic="true"></span><label id="open-filter" class="check"><input id="open-only" type="checkbox" ${discoveryDraft.open ? 'checked' : ''}>${t('openOnly')}</label><label class="check"><input id="fav-only" type="checkbox" ${discoveryDraft.favorites ? 'checked' : ''}>${t('favoritesOnly')}</label></div><label><span class="sr-only">${t('sort')}</span><select id="sort" class="sort"><option value="default">${t('recommended')}</option><option value="name" ${discoveryDraft.sort === 'name' ? 'selected' : ''}>${t('nameSort')}</option></select></label></div>
        <p id="sort-note" class="muted small">${t('noLiveSort')}</p>
        <div class="discovery-utilities"><button type="button" class="button quiet" data-action="reset">${t('reset')}</button>${window.YM_RECENT.link()}</div>
        <details class="search-share-details"><summary>${t('designShare')}</summary>${window.YM_ACTIONS.filterTools()}</details>
        <h2 id="result-heading" class="result-heading" tabindex="-1">${t('regionResults')}</h2><div id="store-list" class="region-results"></div>
      </section>`;
  }
  function shopPage(s) {
    if (real(s))
      return (
        '<a href="/" class="back">← ' +
        t('back') +
        '</a><div class="profile-heading"><span class="directory-badge">' +
        t('directoryOnly') +
        ' · ' +
        t('unconnected') +
        '</span><h1>' +
        nameHTML(s) +
        '</h1><p class="location">' +
        icon('pin') +
        esc(tr(s.area)) +
        '</p><div class="cuisine-chips">' +
        categoryChips(s) +
        '</div></div><div class="profile-grid"><section>' +
        photo(s, true) +
        '<section class="photo-search-panel"><h2>' + t('explorePhotos') + '</h2>' + mapsPhotoLink(s, 'button secondary') + '<p>' + t('mapsPhotoHint') + '</p></section>' +
        '<section class="section"><h2>' +
        t('about') +
        '</h2><p class="lead">' +
        esc(tr(s.description)) +
        '</p>' +
        (s.address ? '<p>' + esc(tr(s.address)) + '</p>' : '') +
        '</section>' +
        window.YM_ACTIONS.detail(s) +
        window.YM_RESERVATIONS.detail(s) +
        '<div class="compare-tools">' + window.YM_COMPARE.button(s) + '<a href="/#compare" class="text-link">' + t('comparePlaces') + '</a></div>' +
        window.YM_NOTEBOOK.detail(s) +
        selectionPanel(s) +
        operationsPanel(s) +
        '</section><aside class="profile-aside"><div class="panel directory-info"><h2>' +
        t(s.officialUrl ? 'officialInformation' : 'referenceInformation') +
        '</h2><p>' +
        t(s.officialUrl ? 'directoryNote' : 'referenceDirectoryNote') +
        '</p>' +
        (s.officialUrl
          ? external(
              s.officialUrl,
              t('officialWebsite') + icon(),
              'button primary wide'
            )
          : '<p class="muted small">' +
            t('officialWebsiteUnverified') +
            '</p>') +
        '<div class="source-info">' +
        external(s.source?.url || s.officialUrl, t('informationSource')) +
        '<p class="muted small">' +
        t('sourceChecked') +
        ' ' +
        sourceDate(s) +
        '</p></div><p class="muted small">' +
        t(s.officialUrl ? 'officialCheckNote' : 'referenceCheckNote') +
        '</p></div></aside></div>' +
        waitingPanel(s)
      );
    return (
      '<a href="/" class="back">← ' +
      t('back') +
      '</a><div class="profile-grid"><section><div class="profile-heading"><span class="eyebrow">' +
      t('sampleShop') +
      '</span><h1>' +
      nameHTML(s) +
      '</h1><p class="location">' +
      icon('pin') +
      esc(tr(s.area)) +
      '</p><div class="cuisine-chips">' +
      categoryChips(s) +
      '</div><p class="lead">' +
      esc(tr(s.description)) +
      '</p><p class="muted small">' +
      t('fictional') +
      '</p></div>' +
      photo(s) +
      '<section class="section"><h2>' +
      t('about') +
      '</h2><dl class="details"><div><dt>' +
      t('hours') +
      '</dt><dd>' +
      esc(s.hours) +
      '</dd></div><div><dt>' +
      t('budget') +
      '</dt><dd>' +
      esc(s.budget) +
      '</dd></div></dl></section><section class="section"><h2>' +
      t('menu') +
      '</h2><div class="menu-list">' +
      (s.menu || [])
        .map(
          (m) =>
            '<div><span>' +
            esc(tr(m.name)) +
            '</span><b>¥' +
            Number(m.price).toLocaleString() +
            '</b></div>'
        )
        .join('') +
      '</div><p class="muted small">' +
      t('sampleMenu') +
      '</p></section></section><aside class="profile-aside"><div id="store-stats" class="panel"></div><button class="button secondary wide" data-qr="' +
      esc(s.id) +
      '">' +
      icon('qr') +
      t('qr') +
      '</button>' +
      note('notificationNote') +
      '<p class="muted small">' +
      t('browserNote') +
      '</p></aside></div>'
    );
  }
  function storeStats() {
    const s = store(currentStore());
    if (!s || real(s) || !$('#store-stats')) return;
    $('#store-stats').innerHTML =
      `<div class="section-heading"><h2>${t('queueTitle')}</h2><span class="pill ${s.accepting ? 'open' : ''}">${t(s.accepting ? 'accepting' : 'paused')}</span></div><div class="big-number">${s.waitingGroups}<small>${t('groups')}</small></div><div class="queue-people">${s.waitingPeople} ${t('people')} · ${t('called')} ${s.calledGroups} ${t('groups')}</div><div class="estimate"><span>${icon('clock')}${t('wait')}</span><strong>${range(s.estimate)}</strong></div><p class="muted small">${t('estimateNote')}</p><button class="button primary wide" data-join="${esc(s.id)}" ${!s.accepting || mine.activeEntry ? 'disabled' : ''}>${t(mine.activeEntry ? 'mine' : s.accepting ? 'join' : 'paused')}${icon()}</button>${mine.activeEntry ? `<a class="text-link" href="/mine">${t('mine')} ${icon()}</a>` : ''}${!s.accepting ? `<p class="small">${t('closedNote')}</p>` : ''}`;
  }
  const currentStore = () =>
    decodeURIComponent(location.pathname.match(/^\/s\/([^/]+)$/)?.[1] || '');
  function ticketCard(e) {
    const s = store(e.storeId),
      isActive = active(e);
    return `<article class="ticket-card ${isActive ? 'active-ticket' : ''} ${e.state === 'called' ? 'is-called' : ''}"><div class="ticket-top"><a href="/s/${encodeURIComponent(e.storeId)}">${s ? nameHTML(s) : esc(e.storeId)}</a><span class="pill state-${e.state}">${t(e.state)}</span></div><div class="ticket-number"><div><small>${t('ticket')}</small><strong>${esc(e.number)}</strong></div><span>${e.partySize} ${t(e.partySize === 1 ? 'person' : 'people')} · ${t(e.seatPreference)}${e.isSample ? ` · ${t('sample')}` : ''}</span></div>${isActive ? `<div class="ticket-metrics"><div><span>${t('ahead')}</span><strong>${e.ahead}<small>${t('groups')}</small></strong></div><div><span>${t('wait')}</span><strong>${range(e.estimate)}</strong></div></div>${e.state === 'called' ? `<div class="call-notice"><b>${t('calledNote')}</b><p>${t('deadline')}: <strong>${date(e.deadlineAt)}</strong></p></div>` : e.ahead <= 2 ? note('returnSoon') : ''}${e.away ? `<span class="pill">${t('awayOn')}</span>` : ''}${e.arrivedAt ? `<p class="small">${icon('check')}${t('returnedDone')} · ${t('returnedNote')}</p>` : ''}${e.extension?.requested ? `<p class="extension-status">${t(e.extension.decision === 'approved' ? 'approved' : e.extension.decision === 'denied' ? 'denied' : 'pending')}</p>` : ''}<div class="ticket-actions">${e.state === 'waiting' ? `<button class="button secondary" data-ticket="${esc(e.id)}" data-op="away" data-away="${!e.away}">${t(e.away ? 'awayOff' : 'away')}</button>` : ''}<button class="button secondary" data-ticket="${esc(e.id)}" data-op="return" ${e.arrivedAt ? 'disabled' : ''}>${t(e.arrivedAt ? 'returnedDone' : 'returned')}</button>${e.state === 'called' ? `<button class="button secondary" data-ticket="${esc(e.id)}" data-op="extension" ${e.extension?.requested || e.extension?.used ? 'disabled' : ''}>${t('extension')}</button>` : ''}<button class="button quiet danger" data-ticket="${esc(e.id)}" data-op="cancel">${t('cancel')}</button></div>${e.state === 'called' ? `<p class="muted small">${t('extensionNote')}</p>` : ''}<p class="muted small">${t('estimateNote')}</p>` : ''}<div class="ticket-foot"><span>${t('joined')}: ${date(e.joinedAt)}</span><span>${e.contact.mode === 'phone' ? `${esc(e.contact.masked)} · ${t('unverified')}` : t('browser')}</span></div>${isActive ? `<p class="muted small">${t('expires')}: ${date(e.expiresAt)}</p>` : ''}</article>`;
  }
  function minePage() {
    return `<section class="page-heading"><span class="eyebrow">${t('mine')}</span><h1>${t('myTitle')}</h1><p>${t('ownerNote')}</p></section>${note('notificationNote')}<div id="my-tickets" class="mine-list"></div><p class="muted small">${t('timezone')}</p>`;
  }
  function myTickets() {
    if (!$('#my-tickets')) return;
    const a = mine.entries.filter(active),
      h = mine.entries.filter((e) => !active(e));
    $('#my-tickets').innerHTML = mine.entries.length
      ? `${a.map(ticketCard).join('')}${h.length ? `<h2 class="history-heading">${t('history')}</h2>${h.map(ticketCard).join('')}` : ''}`
      : `<div class="empty"><h2>${t('noTicket')}</h2><a class="button primary" href="/">${t('discover')}</a></div>`;
  }
  function staffPage() {
    return `<section class="page-heading"><span class="eyebrow coral">${t('staffPreviewLabel')}</span><h1>${t('staffTitle')}</h1><p>${t('staffLocal')}</p></section>${!local ? note('localOnly') : `<div id="staff-body"></div>`}`;
  }
  function staffGate() {
    const el = $('#staff-body');
    if (!el) return;
    el.innerHTML = `<form id="staff-login" class="panel gate"><h2>${t('startStaff')}</h2><p class="muted">${t('staffLocal')}</p><label>${t('chooseStore')}<select name="storeId" required>${data.stores.map((s) => `<option value="${esc(s.id)}">${esc(nameText(s))}</option>`).join('')}</select></label><label class="check consent"><input type="checkbox" name="consent" required>${t('staffConsent')}</label><button class="button primary" type="submit">${t('startStaff')}${icon()}</button><p class="form-error" role="alert"></p></form>`;
  }
  function staffActive() {
    const el = $('#staff-body');
    if (!el) return;
    const s = queue?.store || store(session.storeId);
    el.innerHTML = `<div class="staff-session panel"><div><span class="eyebrow">${t('session')}</span><h2>${nameHTML(s)}</h2><p class="muted small">${t('sessionUntil')}: ${date(session.expiresAt)}</p></div><button class="button secondary" data-action="staff-end">${t('endStaff')}</button></div><p class="muted small">${t('switchNote')}</p><div class="staff-layout"><section><div id="staff-metrics"></div><div class="staff-tools"><button class="button primary" id="call-next" data-action="call-next">${icon('clock')}${t('callNext')}</button><button class="button secondary" data-action="sample">+ ${t('demoArrival')}</button></div><h2>${t('queue')}</h2><div id="staff-entries"></div></section><aside><form id="settings-form" class="panel"><h2>${t('settings')}</h2><label class="check"><input name="accepting" type="checkbox" ${s?.accepting ? 'checked' : ''}>${t('intake')}</label><label>${t('interval')}<input name="averageMinutes" type="number" min="2" max="20" required value="${s?.averageMinutes || 5}"></label><p class="muted small">${t('estimateNote')}</p><button class="button primary wide" type="submit">${t('save')}</button><p class="form-error" role="alert"></p></form>${categoryManager(s)}${note('notificationNote')}</aside></div>`;
    staffData();
    syncStaffCategories();
  }
  function categoryManager(s) {
    return (
      '<section class="panel category-manager"><h2>' +
      t('manageCategories') +
      '</h2><p class="muted small">' +
      t('categoryScope') +
      '</p><form id="category-selection-form"><fieldset><legend>' +
      t('assignCategories') +
      '</legend><div id="staff-categories" class="category-checks"></div></fieldset><p class="form-error" role="alert"></p><button type="submit" class="button secondary wide">' +
      t('saveCategories') +
      '</button></form><form id="category-create-form"><h3>' +
      t('createCategory') +
      '</h3><p class="muted small">' +
      t('categoryCreationNote') +
      '</p>' +
      ['ja', 'ko', 'en']
        .map(
          (l) =>
            '<label>' +
            t('categoryName' + l) +
            '<input name="category-' +
            l +
            '" lang="' +
            l +
            '" maxlength="36" required autocomplete="off"></label>'
        )
        .join('') +
      '<p class="form-error" role="alert"></p><button type="submit" class="button primary wide">' +
      t('createCategory') +
      '</button></form></section>'
    );
  }
  function syncStaffCategories() {
    const list = $('#staff-categories'),
      form = $('#category-selection-form');
    if (!list || !form) return;
    const selected = categoryIds(queue?.store || store(session?.storeId) || {});
    for (const c of taxonomy()) {
      let input = $$('input', list).find((x) => x.value === c.id);
      if (!input) {
        list.insertAdjacentHTML(
          'beforeend',
          '<label class="check"><input type="checkbox" name="categoryIds" value="' +
            esc(c.id) +
            '"><span></span></label>'
        );
        input = $$('input', list).find((x) => x.value === c.id);
      }
      input.nextElementSibling.textContent = tr(c.name);
      if (!form.dataset.dirty) input.checked = selected.includes(c.id);
    }
  }
  function staffData() {
    if (!queue || !$('#staff-metrics')) return;
    syncStaffCategories();
    const m = queue.metrics;
    $('#staff-metrics').innerHTML = `<div class="metric-grid">${[
      ['waitingGroups', 'queue'],
      ['calledGroups', 'called'],
      ['seatedToday', 'seatedToday'],
      ['cancelledToday', 'cancelledToday'],
      ['missedToday', 'missedToday'],
    ]
      .map(
        ([k, l]) => `<div><span>${t(l)}</span><strong>${m[k]}</strong></div>`
      )
      .join('')}</div>`;
    $('#call-next').disabled = !queue.entries.some(
      (e) => e.state === 'waiting'
    );
    $('#call-next').title = $('#call-next').disabled
      ? t('noWaitReason')
      : t('callAsk');
    $('#staff-entries').innerHTML = queue.entries.length
      ? queue.entries
          .map(
            (e) =>
              `<article class="staff-entry ${e.state === 'called' ? 'is-called' : ''}"><div class="staff-entry-heading"><strong>${esc(e.number)}</strong><span class="pill state-${e.state}">${t(e.state)}</span>${e.isSample ? `<span class="sample">${t('sample')}</span>` : ''}<span>${e.partySize} ${t(e.partySize === 1 ? 'person' : 'people')} · ${t(e.seatPreference)}</span></div><p class="muted small">${date(e.joinedAt)} · ${e.contact.mode === 'phone' ? `${esc(e.contact.masked)} · ${t('unverified')}` : t('browser')}${e.away ? ` · ${t('awayOn')}` : ''}${e.arrivedAt ? ` · ${t('returnedDone')}` : ''}</p>${e.state === 'called' ? `<p class="small">${t('deadline')}: ${date(e.deadlineAt)}</p><div class="ticket-actions"><button class="button secondary" data-staff-ticket="${esc(e.id)}" data-op="seat">${t('seatAction')}</button><button class="button quiet danger" data-staff-ticket="${esc(e.id)}" data-op="miss">${t('missAction')}</button>${e.extension?.decision === 'pending' ? `<button class="button secondary" data-staff-ticket="${esc(e.id)}" data-op="approve-extension">${t('approve')}</button><button class="button quiet" data-staff-ticket="${esc(e.id)}" data-op="deny-extension">${t('deny')}</button>` : ''}</div>` : ''}</article>`
          )
          .join('')
      : `<div class="empty">${t('emptyQueue')}</div>`;
  }
  function guidePage() {
    return `<section class="page-heading"><span class="eyebrow">${t('guide')}</span><h1>${t('guideTitle')}</h1><p>${t('directoryNote')}</p></section><div class="guide-steps">${[1, 2, 3].map((i) => `<article class="panel"><span class="step-number">0${i}</span><h2>${t('step' + i)}</h2><p>${t('step' + i + 'Body')}</p></article>`).join('')}</div><section class="guide-details"><article><h2>${t('officialHours')}</h2><p>${t('officialCheckNote')}</p></article><article><h2>${t('historicalReports')}</h2><p>${t('historicalCaution')}</p><p>${t('historicalConditions')}</p></article></section><a class="button primary" href="/">${t('discover')}${icon()}</a>`;
  }
  let lastPublicPath=null;
  async function renderRoute() {
    await window.YM_NOTEBOOK.flush?.();
    cancelDraw();
    const token = ++routeToken;
    setNav();
    window.YM_PWA.refreshLocale?.();
    const main = $('#main');
    main.className = 'shell main';
    main.setAttribute('aria-busy', String(!data));
    if (!data) {
      main.innerHTML = `<div class="empty">${t('loading')}</div>`;
      return;
    }
    const p = location.hash === '#places-settings' ? '/places-settings' : location.hash === '#places' ? '/places' : location.hash === '#reservations' ? '/reservations' : location.hash === '#planner' ? '/planner' : location.hash === '#recent' ? '/recent' : location.hash === '#saved' ? '/saved' : location.hash === '#compare' ? '/compare' : location.hash === '#install' ? '/install' : location.pathname;
    document.body.classList.toggle('planner-route', p === '/planner');
    window.YM_PLACES.route(p);
    window.YM_RESERVATIONS.route(p);
    const newPublicView=lastPublicPath!==p;lastPublicPath=p;
    if (p === '/') {
      main.innerHTML = discover();
      cards();
    } else if (p === '/places'||p === '/places-settings') {
      window.YM_PLACES.render(main,p==='/places-settings');
    } else if (p === '/reservations') {
      window.YM_RESERVATIONS.render(main);
    } else if (p === '/planner') {
      window.YM_PLANNER.render(main);
    } else if (p === '/install') {
      window.YM_PWA.render(main);
    } else if (p === '/compare') {
      window.YM_COMPARE.render(main);
    } else if (p === '/recent') {
      window.YM_RECENT.render(main);
    } else if (p === '/saved') {
      window.YM_NOTEBOOK.render(main);
    } else if (p === '/mine') {
      main.innerHTML = minePage();
      myTickets();
    } else if (p === '/guide') main.innerHTML = guidePage();
    else if (p === '/staff') {
      main.innerHTML = staffPage();
      if (local) {
        try {
          session = await api('/api/staff/session');
          if (token !== routeToken) return;
          if (session.active) {
            queue = await api('/api/staff/queue');
            if (token === routeToken) staffActive();
          } else staffGate();
        } catch (e) {
          if (token === routeToken) {
            staffGate();
            toast(errorText(e));
          }
        }
      }
    } else if (p.startsWith('/s/')) {
      const s = store(currentStore());
      main.innerHTML = s
        ? shopPage(s)
        : `<div class="empty"><h1>${t('notFound')}</h1><a href="/">${t('discover')}</a></div>`;
      storeStats();
      if(s&&real(s)&&newPublicView)await window.YM_RECENT.record(s.id);
    } else
      main.innerHTML = `<div class="empty"><h1>${t('notFound')}</h1><a href="/">${t('discover')}</a></div>`;
  }
  function navigate(url) {
    if ($('#modal').open) $('#modal').close();
    history.pushState({}, '', url);
    renderRoute().then(() => $('#main').focus({preventScroll:true}));
    window.scrollTo(0, 0);
  }
  function modal(html, kind) {
    modalKind = kind;
    const d = $('#modal');
    d.innerHTML = `<div class="dialog-head"><span class="eyebrow">YORIMICHI / ${t('previewLabel')}</span><button class="icon-button" data-action="modal-close" aria-label="${t('close')}">${icon('close')}</button></div>${html}`;
    d.showModal();
  }
  function joinDialog(id) {
    const s = store(id);
    if (!s || real(s)) return;
    joinKey = requestKey();
    modal(
      `<h2 id="modal-title">${t('join')}</h2><p class="muted">${nameHTML(s)}</p><form id="join-form" data-store="${esc(id)}"><div class="form-grid"><label>${t('party')}<select name="partySize">${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}">${i + 1} ${t(i === 0 ? 'person' : 'people')}</option>`).join('')}</select></label><label>${t('seat')}<select name="seatPreference">${['any', 'table', 'counter'].map((k) => `<option value="${k}">${t(k)}</option>`).join('')}</select></label></div><fieldset><legend>${t('contact')}</legend><div class="mode-options"><label><input type="radio" name="contactMode" value="browser" checked>${t('browser')}</label><label><input type="radio" name="contactMode" value="phone">${t('phone')}</label></div></fieldset><p class="small muted">${t('browserNote')}</p><div id="phone-fields" hidden><label>${t('country')}<select name="phoneCountry"><option value="JP">${t('tokyo') === '東京' ? '日本 / +81' : lang === 'ko' ? '일본 / +81' : 'Japan / +81'}</option><option value="KR">${lang === 'ja' ? '韓国' : lang === 'ko' ? '한국' : 'Korea'} / +82</option><option value="INTL">${t('intl')}</option></select></label><label>${t('phoneLabel')}<input name="phone" type="tel" inputmode="tel" autocomplete="off" placeholder="090-0000-0000" maxlength="32"></label><p class="small muted">${t('phoneNote')}</p></div>${note('notificationNote', 'notice slim')}<label class="check consent"><input name="consent" type="checkbox" required>${t('consent')}</label><p class="small muted">${t('joinFoot')}</p><p class="form-error" role="alert"></p><button class="button primary wide" type="submit">${t('submit')}${icon()}</button></form>`,
      'join'
    );
  }
  async function qrDialog(id) {
    if (real(store(id))) return;
    qrStore = id;
    try {
      const q = await api(`/api/stores/${encodeURIComponent(id)}`);
      modal(
        `<h2 id="modal-title">${t('qrTitle')}</h2><p>${nameHTML(q.store)}</p><div class="qr-image"><img src="${esc(q.qr.png)}" alt="${t('qr')}" width="240" height="240"></div><p class="small">${t('qrNote')}</p><label class="sr-only" for="qr-url">URL</label><input id="qr-url" class="url-input" readonly value="${esc(q.qr.url)}"><div class="dialog-buttons"><a class="button primary" href="${esc(q.qr.png)}" download="yorimichi-${esc(id)}.png">${t('download')}</a><button class="button secondary" data-action="copy">${t('copy')}</button></div><p class="small muted">${t(q.qr.phoneReady ? 'phoneReady' : 'phoneNotReady')}</p>`,
        'qr'
      );
    } catch (e) {
      toast(errorText(e));
    }
  }
  function ask(message, label = t('proceed')) {
    return new Promise((resolve) => {
      const d = $('#confirm-dialog');
      d.innerHTML = `<h2 id="confirm-title">${label}</h2><p>${message}</p><form method="dialog" class="dialog-buttons"><button class="button secondary" value="no">${t('goBack')}</button><button class="button primary" value="yes">${label}</button></form>`;
      d.returnValue = '';
      d.addEventListener('close', () => resolve(d.returnValue === 'yes'), {
        once: true,
      });
      d.showModal();
    });
  }
  async function refresh() {
    if (document.hidden || navigator.onLine === false) return;
    if (refreshBusy) {
      refreshAgain = true;
      return;
    }
    refreshBusy = true;
    try {
      const [b, m] = await Promise.all([
        api('/api/bootstrap'),
        api('/api/mine'),
      ]);
      data = currentCatalog(b);
      mine = m;
      connected = true;
      connection();
      setNav();
      cards();
      storeStats();
      myTickets();
      if (session?.active && location.pathname === '/staff') {
        try {
          queue = await api('/api/staff/queue');
          staffData();
        } catch (e) {
          if (['staff_expired', 'staff_required'].includes(e.code)) {
            session = null;
            queue = null;
            staffGate();
          } else throw e;
        }
      }
    } catch (e) {
      connected = false;
      connection();
    } finally {
      refreshBusy = false;
      if (refreshAgain) {
        refreshAgain = false;
        schedule();
      }
    }
  }
  let debounce;
  function schedule() {
    clearTimeout(debounce);
    debounce = setTimeout(refresh, 280);
  }
  async function mutate(button, fn, success) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    const text = button.innerHTML;
    button.textContent = t('working');
    try {
      await fn();
      if (success) toast(t(success));
      await refresh();
    } catch (e) {
      toast(errorText(e));
      if (e.code === 'invalid_state') await refresh();
      throw e;
    } finally {
      busy = false;
      if (button.isConnected) {
        button.disabled =
          button.id === 'call-next' &&
          !queue?.entries.some((e) => e.state === 'waiting');
        button.innerHTML = text;
      }
    }
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button,a');
    if (!b) return;
    try {
      if (b.classList.contains('skip')) { e.preventDefault(); $('#main').focus({preventScroll:true}); $('#main').scrollIntoView({block:'start'}); return; }
      if (
        b.tagName === 'A' &&
        !b.hasAttribute('download') &&
        !b.hasAttribute('data-document') &&
        b.target !== '_blank' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey
      ) {
        const u = new URL(b.href, location.href);
        if (
          u.origin === location.origin &&
          !u.hash &&
          !u.pathname.startsWith('/api/')
        ) {
          e.preventDefault();
          navigate(u.pathname + u.search);
          return;
        }
      }
      if (b.hasAttribute('data-region')) {
        if ($('#city').value !== b.dataset.region) cancelDraw();
        $('#city').value = b.dataset.region;
        cards(true);
        return;
      }
      if (b.hasAttribute('data-more-region')) {
        const id = b.dataset.moreRegion, nextId = b.dataset.nextVenue;
        regionLimits[id] = (regionLimits[id] || 6) + 6;
        cards();
        const nextCard = document.getElementById('venue-card-' + nextId);
        nextCard?.querySelector('h3 a')?.focus({ preventScroll: true });
        nextCard?.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (b.hasAttribute('data-category')) {
        $('#category').value = b.dataset.category;
        cards(true);
        return;
      }
      if (b.dataset.favorite) {
        const id=b.dataset.favorite;
        await window.YM_PERSONAL.withPersonalLock(async()=>{
          let latest;try{latest=window.YM_PERSONAL.favoriteIds(read('ym-favorites',[]));}catch{flagStorageIssue('ym-favorites');toast(t('storageFailure'));return;}
          const nextFavorites=latest.includes(id)?latest.filter(x=>x!==id):[...latest,id];
          if(nextFavorites.length>1000){toast(t('personalLimit'));return;}
          if (!save('ym-favorites', nextFavorites)) { toast(t('storageFailure')); return; }
          favorites=nextFavorites;window.YM_NOTEBOOK.syncFavorites();cards();
        }).catch(error=>toast(t(error?.code==='personal_lock_unavailable'?'personalLockRequired':'storageFailure')));
        return;
      }
      if (b.dataset.join) {
        joinDialog(b.dataset.join);
        return;
      }
      if (b.dataset.qr) {
        await qrDialog(b.dataset.qr);
        return;
      }
      if (b.dataset.ticket) {
        const op = b.dataset.op;
        if (op === 'cancel' && !(await ask(t('cancelAsk'), t('cancel'))))
          return;
        await mutate(
          b,
          () =>
            api(
              `/api/mine/${encodeURIComponent(b.dataset.ticket)}/${op}`,
              op === 'away' ? { away: b.dataset.away === 'true' } : {}
            ),
          'statusUpdated'
        );
        return;
      }
      if (b.dataset.staffTicket) {
        await mutate(
          b,
          () =>
            api(
              `/api/staff/entries/${encodeURIComponent(b.dataset.staffTicket)}/action`,
              {
                action: b.dataset.op,
              }
            ),
          'statusUpdated'
        );
        return;
      }
      switch (b.dataset.action) {
        case 'explore':
          $('#search').focus({ preventScroll: true });
          $('#explore').scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          break;
        case 'food-draw':
          startFoodDraw();
          break;
        case 'food-matches':
          viewFoodMatches();
          break;
        case 'reset':
          $('#search').value = '';
          $('#city').value = '';
          $('#category').value = '';
          $('#sort').value = 'default';
          if ($('#booking')) $('#booking').value = '';
          $('#open-only').checked = false;
          $('#fav-only').checked = false;
          cards(true);
          break;
        case 'modal-close':
          $('#modal').close();
          break;
        case 'copy':
          try {
            await navigator.clipboard.writeText($('#qr-url').value);
            toast(t('copied'));
          } catch {
            $('#qr-url').select();
            toast(t('copyFail'));
          }
          break;
        case 'retry':
          await boot();
          break;
        case 'staff-end':
          if (await ask(t('endAsk'), t('endStaff'))) {
            await mutate(b, () => api('/api/staff/session', null, 'DELETE'));
            session = null;
            queue = null;
            staffGate();
          }
          break;
        case 'call-next':
          if (await ask(t('callAsk'), t('callConsent'))) {
            callKey ||= requestKey();
            await mutate(
              b,
              async () => {
                await api('/api/staff/call-next', {
                  idempotencyKey: callKey,
                  acceptDemoCall: true,
                });
                callKey = null;
              },
              'statusUpdated'
            );
          }
          break;
        case 'sample':
          await mutate(
            b,
            () => api('/api/staff/demo-arrival', { partySize: 2 }),
            'sampleAdded'
          );
          break;
      }
    } catch {}
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'search') cards();
    if (e.target.closest('#join-form')) joinKey = requestKey();
    if (e.target.closest('#category-selection-form'))
      $('#category-selection-form').dataset.dirty = 'true';
  });
  document.addEventListener('change', async (e) => {
    if (e.target.id === 'language') {
      const drafts = [...$$('input,select,textarea')]
        .filter((x) => x.id !== 'language')
        .map((x) => ({
          name: x.name,
          id: x.id,
          value: x.value,
          checked: x.checked,
          type: x.type,
        }));
      const kind = modalKind,
        joinStore = $('#join-form')?.dataset.store;
      lang = e.target.value;
      save('ym-lang', lang);
      const wasOpen = $('#modal').open;
      if (wasOpen) $('#modal').close();
      shell();
      await renderRoute();
      if (wasOpen && kind === 'join' && joinStore) joinDialog(joinStore);
      if (wasOpen && kind === 'qr' && qrStore) await qrDialog(qrStore);
      drafts.forEach((d) => {
        const el = d.id
          ? document.getElementById(d.id)
          : d.name
            ? $$(`[name="${d.name}"]`).find(
                (x) =>
                  !['radio', 'checkbox'].includes(x.type) || x.value === d.value
              )
            : null;
        if (el) {
          el.value = d.value;
          el.checked = d.checked;
        }
      });
      if ($('#phone-fields')) {
        const phoneMode =
          $('input[name="contactMode"]:checked').value === 'phone';
        $('#phone-fields').hidden = !phoneMode;
        $('input[name="phone"]').required = phoneMode;
      }
      if (
        $('#category-selection-form') &&
        drafts.some((d) => d.name === 'categoryIds')
      )
        $('#category-selection-form').dataset.dirty = 'true';
      cards();
    }
    if (e.target.name === 'categoryIds') {
      $('#category-selection-form').dataset.dirty = 'true';
      if ($$('input[name="categoryIds"]:checked').length > 3) {
        e.target.checked = false;
        $('.form-error', $('#category-selection-form')).textContent = t(
          'categorySelectionNote'
        );
      }
    }
    if (e.target.name === 'contactMode') {
      $('#phone-fields').hidden = e.target.value !== 'phone';
      $('input[name="phone"]').required = e.target.value === 'phone';
    }
    if (
      ['city', 'category', 'sort', 'booking', 'open-only', 'fav-only'].includes(
        e.target.id
      )
    )
      cards(true);
  });
  document.addEventListener('submit', async (e) => {
    const f = e.target;
    if (
      ![
        'join-form',
        'staff-login',
        'settings-form',
        'category-selection-form',
        'category-create-form',
      ].includes(f.id)
    )
      return;
    e.preventDefault();
    const form = new FormData(f),
      b = $('button[type="submit"]', f),
      error = $('.form-error', f);
    error.textContent = '';
    try {
      if (f.id === 'category-create-form') {
        await mutate(
          b,
          async () => {
            const result = await api('/api/staff/categories', {
              name: {
                ja: form.get('category-ja'),
                ko: form.get('category-ko'),
                en: form.get('category-en'),
              },
            });
            if (result.category) {
              if (!Array.isArray(data.categories)) data.categories = taxonomy();
              if (!data.categories.some((c) => c.id === result.category.id))
                data.categories.push(result.category);
              syncStaffCategories();
            }
          },
          'categoryCreated'
        );
      } else if (f.id === 'category-selection-form') {
        const ids = form.getAll('categoryIds');
        if (ids.length < 1 || ids.length > 3)
          throw { code: 'invalid_category' };
        await mutate(
          b,
          async () => {
            const result = await api('/api/staff/category-selection', {
              categoryIds: ids,
            });
            if (result.store && queue) queue.store = result.store;
            delete f.dataset.dirty;
            syncStaffCategories();
          },
          'saved'
        );
      } else if (f.id === 'join-form') {
        const payload = {
          storeId: f.dataset.store,
          partySize: Number(form.get('partySize')),
          seatPreference: form.get('seatPreference'),
          contactMode: form.get('contactMode'),
          phoneCountry: form.get('phoneCountry'),
          phone: form.get('contactMode') === 'phone' ? form.get('phone') : '',
          acceptDemo: form.get('consent') === 'on',
          idempotencyKey: joinKey,
        };
        await mutate(b, () => api('/api/waits', payload));
        $('#modal').close();
        navigate('/mine');
      } else if (f.id === 'staff-login') {
        await mutate(b, async () => {
          session = await api('/api/staff/session', {
            storeId: form.get('storeId'),
            acceptLocalDemo: form.get('consent') === 'on',
          });
          queue = await api('/api/staff/queue');
        });
        staffActive();
      } else
        await mutate(
          b,
          () =>
            api('/api/staff/settings', {
              accepting: form.get('accepting') === 'on',
              averageMinutes: Number(form.get('averageMinutes')),
            }),
          'saved'
        );
    } catch (err) {
      error.textContent = errorText(err);
    }
  });
  window.addEventListener('popstate', () => {
    if (location.pathname === '/' && !['#saved','#compare','#install','#recent','#planner','#reservations','#places','#places-settings'].includes(location.hash)) Object.assign(discoveryDraft, window.YM_PERSONAL.restoreFilters(location.search, {}, true));
    if ($('#modal').open) $('#modal').close();
    renderRoute();
  });
  window.addEventListener('hashchange', () => renderRoute().then(() => $('#main').focus({preventScroll:true})));
  document.addEventListener('visibilitychange', () => {
    connection();
    if (!document.hidden) schedule();
  });
  async function boot() {
    shell();
    // Read-only public pages and device notes must not wait on the sample queue API.
    data = currentCatalog({catalog:[],stores:[],categories:[]});
    if (!['/mine','/staff'].includes(location.pathname)) await renderRoute();
    try {
      [data, mine] = await Promise.all([
        api('/api/bootstrap'),
        api('/api/mine'),
      ]);
      data = currentCatalog(data);
      if (['/mine','/staff'].includes(location.pathname)) await renderRoute(); else cards();
      setNav();
    } catch (e) {
      if (['/mine','/staff'].includes(location.pathname)) {
        $('#main').className = 'shell main';
        $('#main').setAttribute('aria-busy','false');
        $('#main').innerHTML = '<div class="empty"><h1>' + t('network') + '</h1><button class="button primary" data-action="retry">' + t('retry') + '</button></div>';
      }
      connection();
    }
  }
  document.addEventListener('error', event => {
    const image = event.target;
    if (image?.tagName !== 'IMG' || !image.closest('.venue-photo')) return;
    const fallback = document.createElement('div'); fallback.className = 'photo-placeholder';
    const message = document.createElement('span'); message.textContent = t('photoUnavailable'); fallback.appendChild(message);
    image.closest('.venue-photo').replaceWith(fallback);
  }, true);
  window.addEventListener('storage', e => {
    if(e.key==='ym-favorites'||e.key===null){
      try{favorites=window.YM_PERSONAL.favoriteIds(read('ym-favorites',[]));window.YM_NOTEBOOK.syncFavorites();cards();}catch{flagStorageIssue('ym-favorites');window.YM_NOTEBOOK.syncFavorites();}
    }
  });
  window.addEventListener('offline', () => connection());
  window.addEventListener('online', () => {connection();schedule();});
  window.YM_PLACES.setup({lang:()=>lang,categories:()=>window.YM_DIRECTORY_CATEGORIES.map(c=>({id:c.id,label:c.name?.[lang]||c.name?.ja||c.label?.[lang]||c.id})),prefill:()=>({region:discoveryDraft.city?t(discoveryDraft.city):'',category:discoveryDraft.category||''})});
  window.YM_ACTIONS.setup({lang:()=>lang,catalog:()=>discoveryRows(),filters:()=>window.YM_PERSONAL.cleanFilters(discoveryDraft),origin:()=>location.origin});
  window.YM_RECENT.setup({lang:()=>lang,catalog:()=>discoveryRows(),notice:message=>toast(message)});
  window.YM_PLANNER.setup({lang:()=>lang,catalog:()=>discoveryRows()});
  window.YM_RESERVATIONS.setup({lang:()=>lang,catalog:()=>discoveryRows()});
  window.YM_PWA.setup({lang:()=>lang});
  window.YM_COMPARE.setup({lang:()=>lang,catalog:()=>discoveryRows(),categoryName,changed:()=>cards(),notice:message=>toast(message)});
  window.YM_NOTEBOOK.setup({lang:()=>lang,catalog:()=>discoveryRows(),favorites:()=>favorites,searchText:s=>[t(s.city),categoryName(s.category)].join(' '),setFavorites:ids=>{favorites=ids;},changed:()=>cards()});
  boot().catch(() => { $('#main').setAttribute('aria-busy','false'); $('#main').innerHTML = '<div class="empty" role="alert">' + t('network') + '<button type="button" class="button primary" data-action="retry">' + t('retry') + '</button></div>'; });
  const stream = new EventSource('/api/events');
  stream.onopen = () => {
    connected = true;
    connection();
    schedule();
  };
  stream.addEventListener('update', () => schedule());
  stream.onerror = () => {
    connected = false;
    connection();
  };
  setInterval(() => {
    // Verify state even when an intermediary leaves an apparently-open SSE stream stale.
    if (!document.hidden) schedule();
  }, 5000);
})();

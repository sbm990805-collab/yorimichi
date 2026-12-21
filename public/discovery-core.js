'use strict';
((root) => {
  const real = (s) => s?.kind === 'real' || s?.queueEnabled === false;
  function regions(stores) {
    const counts = new Map();
    for (const s of Array.isArray(stores) ? stores : []) {
      if (!s || typeof s.city !== 'string' || !s.city) continue;
      counts.set(s.city, (counts.get(s.city) || 0) + 1);
    }
    const order = [
      'tokyo',
      'osaka',
      'kyoto',
      'fukuoka',
      'nagoya',
      'hiroshima',
      'sapporo',
      'kobe',
      'yokohama',
      'sendai',
      'kanazawa',
      'kagawa',
      'nagano',
    ];
    return [...counts]
      .map(([id, count]) => ({ id, count }))
      .sort((a, b) => {
        const ai = order.indexOf(a.id),
          bi = order.indexOf(b.id);
        return (
          (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi) || a.id.localeCompare(b.id)
        );
      });
  }
  function cuisineCounts(stores, categories, city = '') {
    const counts = Object.fromEntries(
      (Array.isArray(categories) ? categories : [])
        .filter((c) => c && typeof c.id === 'string')
        .map((c) => [c.id, 0])
    );
    const seen = new Set();
    let total = 0;
    for (const s of Array.isArray(stores) ? stores : []) {
      if (
        !s ||
        !real(s) ||
        !s.id ||
        seen.has(s.id) ||
        (city && s.city !== city)
      )
        continue;
      seen.add(s.id);
      total++;
      const ids = s.categoryIds?.length ? s.categoryIds : [s.category];
      for (const id of new Set(ids))
        if (Object.hasOwn(counts, id)) counts[id]++;
    }
    return { total, counts };
  }
  function buildPool(stores, categories, { city = '', mode = 'real' } = {}) {
    if (!['real', 'sample'].includes(mode)) return [];
    const taxonomy = new Map(
      (Array.isArray(categories) ? categories : [])
        .filter(
          (c) =>
            c &&
            typeof c.id === 'string' &&
            c.name &&
            ['ja', 'ko', 'en'].every(
              (l) => typeof c.name[l] === 'string' && c.name[l].trim()
            )
        )
        .map((c) => [c.id, c])
    );
    const grouped = new Map();
    for (const s of Array.isArray(stores) ? stores : []) {
      if (
        !s ||
        typeof s.id !== 'string' ||
        !s.id ||
        (real(s) ? 'real' : 'sample') !== mode ||
        (city && s.city !== city)
      )
        continue;
      if (mode === 'sample' && s.accepting === false) continue;
      const ids =
        Array.isArray(s.categoryIds) && s.categoryIds.length
          ? s.categoryIds
          : [s.category];
      for (const id of new Set(ids)) {
        const c = taxonomy.get(id);
        if (!c) continue;
        if (!grouped.has(id))
          grouped.set(id, {
            categoryId: id,
            name: { ...c.name },
            storeIds: [],
            cityIds: [],
            storeCount: 0,
          });
        const entry = grouped.get(id);
        if (!entry.storeIds.includes(s.id)) entry.storeIds.push(s.id);
        if (s.city && !entry.cityIds.includes(s.city))
          entry.cityIds.push(s.city);
        entry.storeCount = entry.storeIds.length;
      }
    }
    return [...grouped.values()];
  }
  function draw(pool, previousId = null, rng = Math.random) {
    if (!Array.isArray(pool) || !pool.length) return null;
    const candidates =
      pool.length > 1 ? pool.filter((c) => c.categoryId !== previousId) : pool;
    if (!candidates.length) return pool[0];
    const value = rng();
    if (!Number.isFinite(value) || value < 0 || value >= 1)
      throw new RangeError('Random value must be within [0,1)');
    return candidates[Math.floor(value * candidates.length)];
  }
  function dayKey(now = Date.now()) {
    const value = now instanceof Date ? now.valueOf() : Number(now);
    if (!Number.isFinite(value)) throw new RangeError('Invalid timestamp');
    return new Date(value + 9 * 3600000).toISOString().slice(0, 10);
  }
  function bookingMatches(method, filter = '') {
    if (!filter) return true;
    if (filter === 'online') return method === 'online' || method === 'mixed';
    return ['onsite', 'phone', 'unknown'].includes(filter) && method === filter;
  }
  root.YM_DISCOVERY = Object.freeze({
    bookingMatches,
    regions,
    cuisineCounts,
    buildPool,
    draw,
    dayKey,
  });
})(globalThis);

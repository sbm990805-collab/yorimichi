'use strict';
((root) => {
  const text = (value, lang) => typeof value === 'string' ? value : value?.[lang] || value?.ja || value?.en || '';

  function buildPlan(rawRecords, rawVisits, catalog, lang = 'ja') {
    const records = root.YM_PERSONAL.records(rawRecords);
    const visits = root.YM_PERSONAL.visitMarks(rawVisits);
    const stores = new Map(catalog.filter(s => s.id?.startsWith('real-')).map(s => [s.id, s]));
    const groups = new Map();
    let unknown = 0, completed = 0, total = 0;
    for (const [id, record] of Object.entries(records)) {
      if (!record.planned) continue;
      if (visits[id]?.completed) { completed++; continue; }
      const store = stores.get(id);
      if (!store) { unknown++; continue; }
      const date = record.date || '';
      if (!groups.has(date)) groups.set(date, []);
      groups.get(date).push({ id, date, name: text(store.name, lang), japaneseName: text(store.name, 'ja'), address: text(store.address, lang), note: record.note });
      total++;
    }
    return {
      total, unknown, completed,
      groups: [...groups].sort(([a], [b]) => a === '' ? 1 : b === '' ? -1 : a.localeCompare(b))
        .map(([date, entries]) => ({ date, entries: entries.sort((a, b) => a.name.localeCompare(b.name, lang)) })),
    };
  }

  function selectMonth(plan, month = '') {
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Error('invalid_month');
    const groups = month ? plan.groups.filter(g => g.date.startsWith(month + '-')) : plan.groups;
    return { ...plan, groups, total: groups.reduce((sum, g) => sum + g.entries.length, 0) };
  }

  function escapeCalendar(value) {
    return String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
  }

  // RFC 5545: fold at 75 UTF-8 octets without splitting a Unicode code point.
  function foldLine(line) {
    let current = '', bytes = 0;
    const lines = [];
    for (const char of line) {
      const cp = char.codePointAt(0), size = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
      if (bytes + size > 75) { lines.push(current); current = ' '; bytes = 1; }
      current += char; bytes += size;
    }
    lines.push(current);
    return lines.join('\r\n');
  }

  function calendar(plan, { includeNotes = false, description = '', now = new Date() } = {}) {
    const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//YORIMICHI//Visit plans//JA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    let count = 0;
    for (const group of plan.groups) {
      if (!group.date) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(group.date)) throw Error('invalid_date');
      for (const item of group.entries) {
        if (!/^real-[a-z0-9-]+$/.test(item.id)) throw Error('invalid_place');
        lines.push('BEGIN:VEVENT', 'UID:' + item.id + '.' + group.date + '@yorimichi.local', 'DTSTAMP:' + stamp,
          'DTSTART;VALUE=DATE:' + group.date.replace(/-/g, ''), 'DURATION:P1D',
          'SUMMARY:' + escapeCalendar(item.name), 'LOCATION:' + escapeCalendar(item.address),
          'DESCRIPTION:' + escapeCalendar([description, includeNotes ? item.note : ''].filter(Boolean).join('\n')),
          'STATUS:TENTATIVE', 'TRANSP:TRANSPARENT', 'END:VEVENT');
        count++;
      }
    }
    if (!count) throw Error('no_dated_plans');
    lines.push('END:VCALENDAR');
    return lines.map(foldLine).join('\r\n') + '\r\n';
  }

  root.YM_PLANNER_CORE = { buildPlan, selectMonth, calendar, escapeCalendar, foldLine };
})(globalThis);

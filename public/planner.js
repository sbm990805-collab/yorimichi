'use strict';
(() => {
  const words = {
    title: ['訪問プラン', '방문 일정', 'Visit plans'],
    intro: ['保存した訪問予定を日付別に確認できます。順番や移動時間は設定していません。予約ではありません。', '저장한 방문 예정을 날짜별로 확인하세요. 방문 순서나 이동 시간은 지정하지 않았으며 예약이 아닙니다.', 'View saved plans by date. No visiting order or travel times are assigned. These are not reservations.'],
    month: ['表示する月', '표시할 월', 'Month to display'], all: ['すべての予定', '전체 일정', 'All plans'],
    notes: ['個人メモも表示・書き出す', '개인 메모도 표시·내보내기', 'Include private notes in display and export'],
    print: ['予定表を印刷・PDF保存', '일정표 인쇄·PDF 저장', 'Print or save as PDF'],
    export: ['表示中の予定をカレンダーファイルに保存 (.ics)', '표시된 일정을 캘린더 파일로 저장 (.ics)', 'Save displayed plans as a calendar file (.ics)'],
    exportNote: ['日付のある予定を終日イベントとして保存します。アカウントには接続しません。取り込みは手動です。日付未定は含めません。', '날짜가 있는 일정만 종일 이벤트 파일로 저장합니다. 계정에 연결하지 않으며 가져오기는 수동입니다. 날짜 미정 일정은 제외합니다.', 'Dated plans become all-day events in a local file. No account connection; import it manually. Undated plans are excluded.'],
    undated: ['日付未定', '날짜 미정', 'Date not set'], count: ['表示件数', '표시 가게', 'Places shown'],
    saved: ['記録を編集', '나의 기록에서 편집', 'Edit in My places'], discover: ['お店を探す', '가게 찾기', 'Discover places'],
    empty: ['表示する訪問予定がありません。「わたしの記録」で訪問予定と日付を設定してください。', '표시할 방문 예정이 없어요. 나의 기록에서 방문 예정과 날짜를 지정해 주세요.', 'No plans to display. Add a visit plan and date in My places.'],
    unreadable: ['保存した記録を読み込めません。元の記録は変更していません。「わたしの記録」で確認してください。', '저장 기록을 읽지 못했어요. 원본은 변경하지 않았습니다. 나의 기록에서 확인해 주세요.', 'Could not read saved records. Originals are unchanged. Check My places.'],
    unknown: ['現在の一覧にない予定は表示していません。元の記録は保持しています。', '현재 목록에 없는 가게의 일정은 표시하지 않았으며 원래 기록은 유지합니다.', 'Plans for currently unlisted places are hidden; original records are kept.'],
    completed: ['訪問済みは予定表から除外します。', '방문 완료한 가게는 일정표에서 제외합니다.', 'Completed visits are excluded from the plan.'],
    downloaded: ['カレンダーファイルを作成しました。自動登録はしていません。', '캘린더 파일을 만들었어요. 자동으로 일정에 등록하지는 않았습니다.', 'Calendar file created. It was not added to any calendar automatically.'],
    failed: ['ファイルを作成できませんでした。記録は変更していません。', '파일을 만들지 못했어요. 기록은 변경하지 않았습니다.', 'Could not create the file. Records are unchanged.'],
    eventNote: ['YORIMICHIの個人訪問プランです。予約・営業時間・空席の保証ではありません。', 'YORIMICHI 개인 방문 계획입니다. 예약·영업시간·빈자리를 보장하지 않습니다.', 'Personal YORIMICHI visit plan. Not a reservation or a guarantee of hours or availability.'],
  };
  let cfg = null, month = '', includeNotes = false, current = null;
  const t = key => words[key][({ ja: 0, ko: 1, en: 2 })[cfg?.lang() || 'ja']];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const active = () => location.hash === '#planner' || location.pathname === '/planner';

  function read() {
    const records = JSON.parse(localStorage.getItem('ym-notebook-v1') || '{}');
    const visits = JSON.parse(localStorage.getItem('ym-visits-v1') || '{}');
    return YM_PLANNER_CORE.selectMonth(YM_PLANNER_CORE.buildPlan(records, visits, cfg.catalog(), cfg.lang()), month);
  }
  function update() {
    if (!active()) return;
    const status = document.querySelector('#planner-status'), list = document.querySelector('#planner-groups');
    if (!status || !list) return;
    const exportStatus = document.querySelector('#planner-export-status');
    if (exportStatus) exportStatus.textContent = '';
    let error = false;
    try { current = read(); } catch { current = null; error = true; }
    status.setAttribute('role', error ? 'alert' : 'status');
    status.textContent = error ? t('unreadable') : t('count') + ': ' + current.total;
    document.querySelector('[data-planner-export]').disabled = !current?.groups.some(g => g.date && g.entries.length);
    document.querySelector('[data-planner-print]').disabled = !current?.total;
    list.innerHTML = error ? '' : `${current.unknown ? `<p class="notice">${current.unknown}: ${t('unknown')}</p>` : ''}${current.groups.map(group => `<section class="planner-day" aria-label="${esc(group.date || t('undated'))}"><h2>${group.date ? `<time datetime="${esc(group.date)}">${esc(new Intl.DateTimeFormat(cfg.lang(), { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(group.date + 'T12:00:00Z')))}</time>` : t('undated')}</h2><ul class="planner-cards">${group.entries.map(item => `<li class="panel planner-card"><h3><a href="/s/${encodeURIComponent(item.id)}">${esc(item.name)}</a></h3>${cfg.lang() !== 'ja' ? `<p class="ja-name">${esc(item.japaneseName)}</p>` : ''}${item.address ? `<p>${esc(item.address)}</p>` : ''}${includeNotes && item.note ? `<p class="planner-note">${esc(item.note)}</p>` : ''}</li>`).join('')}</ul></section>`).join('') || `<div class="empty">${t('empty')}</div>`}`;
  }
  function render(main) {
    main.innerHTML = `<section class="planner-page"><div class="page-heading"><h1>${t('title')}</h1><p>${t('intro')}</p></div><div class="planner-toolbar"><label>${t('month')}<input id="planner-month" type="month" value="${esc(month)}"></label><button class="button quiet" type="button" data-planner-all>${t('all')}</button><label class="check"><input id="planner-notes" type="checkbox" ${includeNotes ? 'checked' : ''}>${t('notes')}</label></div><div class="notebook-tools planner-actions"><a class="button secondary" href="/#saved">${t('saved')}</a><a class="button quiet" href="/">${t('discover')}</a><button class="button secondary" type="button" data-planner-print>${t('print')}</button><button class="button primary" type="button" data-planner-export>${t('export')}</button></div><p class="muted small planner-export-note">${t('exportNote')}</p><p class="muted small">${t('completed')}</p><p id="planner-status" role="status" aria-live="polite"></p><div id="planner-groups"></div><p id="planner-export-status" role="status" aria-live="polite"></p></section>`;
    update();
  }
  document.addEventListener('change', e => {
    if (!cfg || !active()) return;
    if (e.target.id === 'planner-month') { month = /^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value) ? e.target.value : ''; update(); }
    if (e.target.id === 'planner-notes') { includeNotes = e.target.checked; update(); }
  });
  document.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!cfg || !active() || !button) return;
    if (button.hasAttribute('data-planner-all')) { month = ''; document.querySelector('#planner-month').value = ''; update(); }
    if (button.hasAttribute('data-planner-print')) { update(); if (current?.total) window.print(); }
    if (button.hasAttribute('data-planner-export')) {
      const status = document.querySelector('#planner-export-status');
      try {
        // Read again at the user's click; never export an old snapshot from another tab.
        update();
        if (!current) throw Error();
        const contents = YM_PLANNER_CORE.calendar(current, { includeNotes, description: t('eventNote') });
        const url = URL.createObjectURL(new Blob([contents], { type: 'text/calendar;charset=utf-8' }));
        const a = document.createElement('a'); a.href = url; a.download = 'yorimichi-plans-' + (month || 'all') + '.ics';
        a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); status.textContent = t('downloaded');
      } catch { status.textContent = t('failed'); }
    }
  });
  window.addEventListener('storage', e => { if (cfg && ['ym-notebook-v1', 'ym-visits-v1', null].includes(e.key)) update(); });
  window.YM_PLANNER = { setup: options => { cfg = options; }, render, link: () => `<a class="button quiet" href="/#planner">${t('title')}</a>`, words };
})();

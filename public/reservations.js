'use strict';
(() => {
  const words = {
    title: ['予約案内・体験', '예약 안내·체험', 'Booking guide & demo'],
    booking: ['予約方法', '예약 방법', 'How to book'],
    online: ['オンライン予約案内', '온라인 예약 안내', 'Online booking guide'],
    onsite: ['現地受付（事前予約不可）', '현장 예약·접수', 'On-site reception'],
    mixed: ['オンライン予約・現地受付', '온라인 예약·현장 접수', 'Online booking & walk-ins'],
    phone: ['電話予約案内', '전화 예약 안내', 'Phone booking guide'],
    unknown: ['予約方法の確認が必要', '예약 방법 확인 필요', 'Booking method unverified'],
    unknownNote: ['予約の可否を確認できていません。公式情報で店舗に確認してください。', '예약 가능 여부를 확인하지 못했습니다. 공식 안내에서 매장에 확인해 주세요.', 'Booking availability has not been verified. Check with the venue through its official information.'],
    external: ['公式予約ページを開く（外部）', '공식 예약 페이지 열기(외부)', 'Open official booking page (external)'],
    call: ['店舗に電話する', '매장에 전화하기', 'Call the venue'],
    source: ['公式の案内・確認日', '공식 안내·확인일', 'Official source · checked'],
    official: ['公式情報を確認', '공식 안내 확인', 'Check official information'],
    externalNote: ['予約は外部サイト・店舗で行います。このアプリから送信しません。空席・料金・キャンセル条件は予約先でご確認ください。', '실제 예약은 외부 사이트·매장에서 진행합니다. 이 앱에서 매장으로 전송하지 않습니다. 빈자리·요금·취소 조건은 예약처에서 확인하세요.', 'Real bookings are made on the external site or with the venue. This app does not submit them. Check availability, fees and cancellation terms with the provider.'],
    demo: ['架空店の予約体験', '가상 매장 예약 체험', 'Fictional venue booking demo'],
    scope: ['面接用デモです。実在の店舗への予約・通知・支払いは行いません。', '면접용 시연입니다. 실제 매장에 예약·알림·결제를 보내지 않습니다.', 'Interview demo. No reservation, notification or payment is sent to any real venue.'],
    config: ['日本時間・30日先まで・各時間帯6名・1〜6名・同時に5件まで。', '일본 시간 기준 · 30일 이내 · 시간대당 6석 · 1~6명 · 진행 중 예약 최대 5건.', 'Japan time · up to 30 days ahead · 6 seats per slot · 1–6 guests · up to 5 upcoming bookings.'],
    date: ['日付（日本時間）', '날짜(일본 시간)', 'Date (Japan time)'],
    party: ['人数', '인원', 'Guests'], time: ['時間', '시간', 'Time'],
    seats: ['残り', '남은 좌석', 'Seats left'], full: ['満席', '만석', 'Full'], past: ['受付終了', '마감', 'Closed'],
    insufficient: ['人数分の空席なし', '선택한 인원보다 좌석 부족', 'Not enough seats for your party'],
    note: ['体験用メモ（任意・300文字まで）', '시연용 메모(선택·300자 이내)', 'Demo note (optional, up to 300 characters)'],
    privacy: ['氏名・電話番号などの個人情報は入力しないでください。予約はこのブラウザで確認できます。Cookieを削除すると確認できなくなります。', '이름·전화번호 등 개인정보를 입력하지 마세요. 이 브라우저에서 예약을 조회할 수 있으며 쿠키를 삭제하면 조회할 수 없습니다.', 'Do not enter names, phone numbers or other personal information. Bookings belong to this browser; deleting cookies removes access.'],
    review: ['内容を確認', '예약 내용 확인', 'Review booking'],
    preview: ['体験予約の確認', '시연 예약 확인', 'Review demo booking'],
    consent: ['架空店のシミュレーションであり、実際の予約ではないことを確認しました。', '가상 매장 시뮬레이션이며 실제 예약이 아님을 확인했습니다.', 'I understand this is a fictional venue simulation, not a real reservation.'],
    confirm: ['体験予約を確定', '시연 예약 확정', 'Confirm demo booking'], back: ['内容を変更', '내용 수정', 'Edit details'],
    mine: ['このブラウザの体験予約', '이 브라우저의 시연 예약', 'Demo bookings in this browser'],
    reload: ['最新情報を確認', '최신 정보 확인', 'Refresh availability & bookings'],
    empty: ['体験予約はまだありません。', '시연 예약이 아직 없습니다.', 'No demo bookings yet.'],
    booked: ['体験予約済み', '시연 예약됨', 'Demo booked'], cancelled: ['キャンセル済み', '취소됨', 'Cancelled'],
    cancel: ['体験予約をキャンセル', '시연 예약 취소', 'Cancel demo booking'],
    cancelAsk: ['この体験予約をキャンセルしますか？', '이 시연 예약을 취소할까요?', 'Cancel this demo booking?'],
    cancelConfirm: ['キャンセルを確定', '취소 확정', 'Confirm cancellation'], keep: ['予約を残す', '예약 유지', 'Keep booking'],
    saved: ['体験予約を保存しました。実際の店舗には送信していません。', '시연 예약을 저장했습니다. 실제 매장에 전송하지 않았습니다.', 'Demo booking saved. Nothing was sent to a real venue.'],
    cancelledDone: ['体験予約をキャンセルしました。', '시연 예약을 취소했습니다.', 'Demo booking cancelled.'],
    loading: ['読み込み中…', '불러오는 중…', 'Loading…'],
    network: ['処理結果を確認できません。最新情報を確認してください。同じ確定ボタンで再送しても重複登録されません。', '처리 결과를 확인할 수 없습니다. 최신 정보를 확인하세요. 같은 확정 버튼으로 다시 보내도 중복 등록되지 않습니다.', 'Could not confirm the result. Refresh to check your bookings. Retrying the same confirmation will not create duplicates.'],
    unavailable: ['予約情報を読み込めません。接続後に再試行してください。', '예약 정보를 불러오지 못했습니다. 연결 후 다시 시도해 주세요.', 'Could not load booking information. Reconnect and retry.'],
    choose: ['受付可能な時間を選んでください。', '예약 가능한 시간을 선택해 주세요.', 'Choose an available time.'],
    verified: ['予約方法を確認した店舗', '예약 방법을 확인한 가게', 'Venues with verified booking guidance'],
    verifiedNote: ['未確認の店舗もあります。予約方式は変わる場合があるため、最終確認は公式情報でお願いします。', '아직 확인하지 못한 가게도 있습니다. 예약 방식은 바뀔 수 있으므로 공식 안내에서 최종 확인하세요.', 'Some venues remain unverified. Methods can change; check official guidance before booking.'],
    reservation_slot_full: ['その時間は満席になりました。別の時間を選んでください。', '해당 시간이 만석이 됐습니다. 다른 시간을 선택해 주세요.', 'This slot has filled up. Choose another time.'],
    reservation_slot_past: ['過去の時間は予約・キャンセルできません。', '지난 시간은 예약·취소할 수 없습니다.', 'Past slots cannot be booked or cancelled.'],
    reservation_duplicate: ['この時間帯はすでに体験予約済みです。下の一覧を確認してください。', '이미 같은 시간에 시연 예약이 있습니다. 아래 목록을 확인하세요.', 'You already have a demo booking at this time. Check your list below.'],
    reservation_active_limit: ['今後の体験予約は5件までです。不要な予約をキャンセルしてください。', '진행 중 시연 예약은 최대 5건입니다. 불필요한 예약을 취소하세요.', 'You can have up to 5 upcoming demo bookings. Cancel an unused booking first.'],
    reservation_not_found: ['このブラウザの予約が見つかりません。', '이 브라우저의 예약을 찾을 수 없습니다.', 'Booking not found for this browser.'],
    reservation_date_range: ['本日から30日先までの日付を選んでください。', '오늘부터 30일 이내의 날짜를 선택하세요.', 'Choose a date from today through 30 days ahead.'],
    reservation_demo_consent: ['体験予約であることを確認してください。', '시연 예약임을 확인해 주세요.', 'Please acknowledge the demo booking.'],
    rate_limited: ['操作が多すぎます。1分後に再試行してください。', '요청이 많습니다. 1분 후 다시 시도하세요.', 'Too many requests. Try again in a minute.'],
    invalid: ['入力内容を確認して、もう一度お試しください。', '입력 내용을 확인한 뒤 다시 시도하세요.', 'Check your details and try again.'],
  };
  let cfg, generation = 0, state;
  const language = () => cfg?.lang() || 'ja';
  const t = key => words[key]?.[({ ja: 0, ko: 1, en: 2 })[language()]] || words.invalid[({ ja: 0, ko: 1, en: 2 })[language()]];
  const tr = value => value?.[language()] || value?.ja || '';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const active = () => location.hash === '#reservations' || location.pathname === '/reservations';
  // randomUUID is unavailable on plain HTTP when previewing from another device.
  const requestKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  const policy = venue => window.YM_RESERVATION_POLICIES?.stores?.[venue.id] || { method: 'unknown' };
  function external(url, label) {
    try { const u = new URL(url); if (u.protocol !== 'https:' || u.username || u.password) return ''; }
    catch { return ''; }
    return `<a class="button secondary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`;
  }
  function badge(venue) { const p = policy(venue); return `<span class="reservation-badge reservation-${p.method}">${esc(t(p.method))}</span>`; }
  function detail(venue) {
    const p = policy(venue);
    return `<section class="section booking-guide"><h2>${t('booking')}</h2>${badge(venue)}<p>${esc(p.note ? tr(p.note) : t('unknownNote'))}</p><div class="reservation-actions">${p.bookingUrl ? external(p.bookingUrl, t('external')) : ''}${p.phone ? `<a class="button secondary" href="tel:${esc(p.phone)}">${t('call')} ${esc(p.phone)}</a>` : ''}${external(p.sourceUrl || venue.officialUrl, t('official'))}</div>${p.checkedAt ? `<p class="muted small">${t('source')}: ${esc(p.checkedAt)}</p>` : ''}${p.bookingUrl || p.phone ? `<p class="small muted">${t('externalNote')}</p>` : ''}</section>`;
  }
  const valid = token => active() && token === generation && document.querySelector('#reservation-form');
  function status(message = '', error = false) {
    const el = document.querySelector('#reservation-status'); if (!el) return;
    el.setAttribute('role', error ? 'alert' : 'status'); el.textContent = message;
  }
  const errorText = error => words[error.code] ? t(error.code) : error.code === 'network' ? t('network') : t('invalid');
  async function api(path = '', body) {
    let response;
    try {
      response = await fetch('/api/demo-reservations' + path, { credentials: 'same-origin', method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
      const result = await response.json();
      if (!response.ok) throw { code: result.error || 'network' };
      return result;
    } catch (error) { throw error.code ? error : { code: 'network' }; }
  }
  function lock(busy) {
    state.busy = busy;
    document.querySelector('#reservation-fields').disabled = busy || !state.config;
    document.querySelectorAll('[data-reservation-confirm],[data-reservation-back],[data-reservation-cancel-confirm],[data-reservation-reload]').forEach(el => { el.disabled = busy; });
    const confirm = document.querySelector('[data-reservation-confirm]');
    if (confirm && !busy) confirm.disabled = !document.querySelector('#reservation-consent')?.checked;
  }
  function paintSlots() {
    const el = document.querySelector('#reservation-slots');
    el.innerHTML = (state.availability?.slots || []).map(s => `<label class="reservation-slot ${s.available ? '' : 'unavailable'}"><input type="radio" name="reservation-time" value="${esc(s.time)}" ${s.available ? 'required' : 'disabled'}><span><b>${esc(s.time)}</b><small>${s.past ? t('past') : !s.available ? t(s.remaining ? 'insufficient' : 'full') + ` · ${t('seats')} ${s.remaining}` : t('seats') + ' ' + s.remaining}</small></span></label>`).join('');
    document.querySelector('[data-reservation-review]').disabled = !state.availability?.slots.some(s => s.available);
  }
  function paintMine() {
    document.querySelector('#reservation-mine').innerHTML = state.mine.length ? state.mine.map(r => `<article class="panel reservation-receipt"><div class="reservation-receipt-heading"><strong>${t(r.status)}</strong><span class="sample">DEMO</span></div><h3>${esc(tr(state.config.venue.name))}</h3><p><time>${esc(r.date)} ${esc(r.time)} JST</time> · ${t('party')} ${r.partySize}</p><p class="muted small">ID: <code>${esc(r.id)}</code></p>${r.note ? `<p class="reservation-note">${esc(r.note)}</p>` : ''}<p class="muted small">${t('scope')}</p>${r.canCancel ? state.cancelId === r.id ? `<div class="reservation-cancel-review"><p>${t('cancelAsk')}</p><button class="button danger" type="button" data-reservation-cancel-confirm="${esc(r.id)}">${t('cancelConfirm')}</button><button class="button quiet" type="button" data-reservation-keep>${t('keep')}</button></div>` : `<button class="button quiet danger" type="button" data-reservation-cancel="${esc(r.id)}">${t('cancel')}</button>` : ''}</article>`).join('') : `<p class="empty">${t('empty')}</p>`;
  }
  async function refresh(token = generation, initial = false) {
    lock(true); status(t('loading'));
    try {
      if (initial || !state.config) {
        state.config = await api('/config');
        if (!valid(token)) return;
        document.querySelector('#reservation-date').min = state.config.minDate;
        document.querySelector('#reservation-date').max = state.config.maxDate;
        document.querySelector('#reservation-date').value = state.config.defaultDate;
      }
      const date = document.querySelector('#reservation-date').value;
      const partySize = Number(document.querySelector('#reservation-party').value);
      const [availability, mine] = await Promise.all([api('/availability?date=' + encodeURIComponent(date) + '&partySize=' + partySize), api('')]);
      if (!valid(token)) return;
      state.availability = availability; state.mine = mine.reservations;
      paintSlots(); paintMine(); status();
    } catch (error) {
      if (!valid(token)) return;
      state.availability = null; paintSlots(); status(initial ? t('unavailable') : errorText(error), true);
    } finally { if (valid(token)) lock(false); }
  }
  function render(main) {
    const token = ++generation;
    state = { config: null, availability: null, mine: [], pending: null, busy: false, cancelId: null };
    const venues = cfg.catalog().filter(v => window.YM_RESERVATION_POLICIES?.stores?.[v.id]);
    main.innerHTML = `<section class="reservation-page"><div class="page-heading"><h1>${t('title')}</h1><p>${t('externalNote')}</p></div><section class="panel reservation-demo" aria-labelledby="reservation-heading"><span class="sample">DEMO</span><h2 id="reservation-heading">${t('demo')}</h2><p class="notice">${t('scope')}</p><p>${t('config')}</p><p class="small muted">${t('privacy')}</p><form id="reservation-form"><fieldset id="reservation-fields" disabled><legend class="sr-only">${t('demo')}</legend><div class="reservation-inputs"><label>${t('date')}<input id="reservation-date" type="date" required></label><label>${t('party')}<select id="reservation-party">${[1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${n === 2 ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div><fieldset class="reservation-times"><legend>${t('time')}</legend><div id="reservation-slots" class="reservation-slots"></div></fieldset><label>${t('note')}<textarea id="reservation-note" maxlength="300" rows="2"></textarea></label><button class="button primary" type="submit" data-reservation-review disabled>${t('review')}</button></fieldset></form><section id="reservation-preview" hidden></section><div class="reservation-actions"><button type="button" class="button quiet" data-reservation-reload>${t('reload')}</button></div><p id="reservation-status" role="status" aria-live="polite"></p></section><section aria-labelledby="reservation-mine-heading"><h2 id="reservation-mine-heading">${t('mine')}</h2><div id="reservation-mine" class="reservation-receipts"></div></section><details class="panel reservation-verified"><summary>${t('verified')} (${venues.length})</summary><p>${t('verifiedNote')}</p><ul>${venues.map(v => `<li><a href="/s/${encodeURIComponent(v.id)}">${esc(tr(v.name))}</a>${badge(v)}</li>`).join('')}</ul></details></section>`;
    refresh(token, true);
  }
  function leavePreview() {
    state.pending = null;
    document.querySelector('#reservation-preview').hidden = true;
    document.querySelector('#reservation-form').hidden = false;
    document.querySelector('#reservation-date').focus();
  }
  document.addEventListener('submit', event => {
    if (!cfg || !active() || event.target.id !== 'reservation-form') return;
    event.preventDefault(); if (state.busy) return;
    const time = document.querySelector('input[name="reservation-time"]:checked')?.value;
    if (!time || !state.availability?.slots.find(s => s.time === time)?.available) return status(t('choose'), true);
    state.pending = { venueId: state.config.venue.id, date: document.querySelector('#reservation-date').value, time, partySize: Number(document.querySelector('#reservation-party').value), note: document.querySelector('#reservation-note').value, idempotencyKey: requestKey(), acceptDemo: true };
    const p = state.pending, el = document.querySelector('#reservation-preview');
    el.innerHTML = `<h3 tabindex="-1">${t('preview')}</h3><p><b>${esc(tr(state.config.venue.name))}</b></p><p>${esc(p.date)} ${esc(p.time)} JST · ${t('party')} ${p.partySize}</p>${p.note ? `<p class="reservation-note">${esc(p.note)}</p>` : ''}<p class="notice">${t('scope')}</p><label class="check"><input type="checkbox" id="reservation-consent">${t('consent')}</label><div class="reservation-actions"><button type="button" class="button primary" data-reservation-confirm disabled>${t('confirm')}</button><button type="button" class="button quiet" data-reservation-back>${t('back')}</button></div>`;
    document.querySelector('#reservation-form').hidden = true; el.hidden = false; el.querySelector('h3').focus(); status();
  });
  document.addEventListener('change', event => {
    if (!cfg || !active() || state?.busy) return;
    if (['reservation-date', 'reservation-party'].includes(event.target.id)) refresh();
    if (event.target.id === 'reservation-consent') document.querySelector('[data-reservation-confirm]').disabled = !event.target.checked;
  });
  document.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!cfg || !active() || !button || state?.busy) return;
    if (button.hasAttribute('data-reservation-back')) leavePreview();
    if (button.hasAttribute('data-reservation-reload')) return refresh();
    if (button.hasAttribute('data-reservation-cancel')) { state.cancelId = button.dataset.reservationCancel; paintMine(); document.querySelector('[data-reservation-cancel-confirm]')?.focus(); }
    if (button.hasAttribute('data-reservation-keep')) { state.cancelId = null; paintMine(); }
    const booking = button.hasAttribute('data-reservation-confirm');
    const cancelId = button.dataset.reservationCancelConfirm;
    if (!booking && !cancelId) return;
    if (booking && (!state.pending || !document.querySelector('#reservation-consent')?.checked)) return status(t('reservation_demo_consent'), true);
    const token = generation; lock(true); status(t('loading'));
    try {
      await api(booking ? '' : '/' + encodeURIComponent(cancelId) + '/cancel', booking ? state.pending : {});
      if (!valid(token)) return;
      if (booking) leavePreview();
      state.cancelId = null;
      await refresh(token);
      if (valid(token)) status(t(booking ? 'saved' : 'cancelledDone'));
    } catch (error) { if (valid(token)) status(errorText(error), true); }
    finally {
      if (valid(token)) {
        lock(false);
        const confirm = document.querySelector('[data-reservation-confirm]');
        if (confirm) confirm.disabled = !document.querySelector('#reservation-consent')?.checked;
      }
    }
  });
  window.YM_RESERVATIONS = { setup: options => { cfg = options; }, badge, detail, render, route: path => { if (path !== '/reservations') generation++; }, link: () => `<a class="button quiet" href="/#reservations">${t('title')}</a>` };
})();

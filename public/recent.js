'use strict';
(() => {
  const key='ym-recent-v1';
  const words={"lockRequired":["この環境では安全な端末内保存に対応していません。記録は読み取り専用です。HTTPSまたはこの端末のlocalhostと対応ブラウザを使ってください。","이 환경은 안전한 기기 내 저장을 지원하지 않아 기록은 읽기 전용입니다. HTTPS 또는 이 기기의 localhost와 지원 브라우저를 사용하세요.","Safe device storage is unavailable here. Records are read-only. Use HTTPS or localhost on this device with a supported browser."],
    title:['最近見たお店','최근 본 가게','Recently viewed'],
    note:['このブラウザの閲覧履歴を新しい順に最大30件。訪問・予約の記録ではありません。バックアップの対象外です。','이 브라우저의 탐색 기록을 최근순으로 최대30곳 저장합니다. 실제 방문·예약 기록이 아니며 개인 백업 대상이 아닙니다.','Up to30 recently viewed places in this browser. Not visits or reservations, and not included in personal backups.'],
    clear:['閲覧履歴を消す','본 기록 비우기','Clear viewed history'],
    confirm:['閲覧履歴だけを消します。メモ・お気に入り・訪問予定は消しません。','최근 본 기록만 지웁니다. 메모·즐겨찾기·방문 예정은 지우지 않아요.','Only viewed history is cleared. Notes, favorites and plans are kept.'],
    apply:['履歴を消す','기록 비우기','Clear history'],cancel:['キャンセル','취소','Cancel'],
    empty:['最近見たお店はありません。お店の詳細を見ると追加されます。','최근 본 가게가 없어요. 가게 상세를 열면 여기에 추가됩니다.','No recently viewed places. Open a restaurant detail page to add it.'],
    unreadable:['履歴を読み込めません。元のデータは保持しています。内容を確認してから消去できます。','기록을 읽지 못했어요. 원본은 유지했습니다. 확인 후 이 기록만 비울 수 있어요.','Could not read history. The original data is kept. You may explicitly confirm clearing just this history.'],
    failed:['履歴を保存できません。ブラウザの保存設定・空き容量を確認してください。','본 기록을 저장하지 못했어요. 브라우저 저장 설정·용량을 확인하세요.','Could not save viewed history. Check browser storage settings and space.'],
    changed:['別のタブで履歴が変わりました。消す内容をもう一度確認してください。','다른 탭에서 기록이 바뀌었어요. 비울 내용을 다시 확인해 주세요.','History changed in another tab. Review it again before clearing.'],
    cleared:['閲覧履歴を消しました','최근 본 기록을 비웠어요','Viewed history cleared'],
    unknown:['現在の一覧にないお店の履歴も保持しています。','현재 목록에 없는 가게의 본 기록도 유지합니다.','History for currently unlisted places is also retained.'],
    viewed:['閲覧','본 시각','Viewed'],discover:['お店を探す','가게 찾기','Discover places'],saved:['わたしの記録','나의 기록','My places']
  };
  let cfg=null,rows=[],raw=null,error=false,preview=false,previewRaw=null,message='',rev=0,warned=false;
  const t=k=>words[k][({ja:0,ko:1,en:2})[cfg?.lang()||'ja']];
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  function read(){try{raw=localStorage.getItem(key);rows=YM_PERSONAL.readRecent(JSON.parse(raw||'[]'));error=false;return true;}catch{error=true;rows=[];return false;}}
  function refresh(){if(location.hash==='#recent')render(document.querySelector('#main'));}
  function link(){return `<a class="button quiet" href="/#recent">${t('title')}</a>`;}
  async function record(id){
    if(!YM_PERSONAL.personalWritesSupported()){if(!warned){cfg.notice(t('lockRequired'));warned=true;}return false;}
    if(!cfg.catalog().some(s=>s.id===id))return false;
    return YM_PERSONAL.withPersonalLock(async()=>{
      if(!read()){if(!warned){cfg.notice(t('unreadable'));warned=true;}return false;}
      try{const next=YM_PERSONAL.pushRecent(rows,id,new Date().toISOString());localStorage.setItem(key,JSON.stringify(next));rows=next;raw=JSON.stringify(next);rev++;return true;}
      catch{if(!warned){cfg.notice(t('failed'));warned=true;}return false;}
    });
  }
  function render(main){
    read();const catalog=cfg.catalog(),known=rows.map(r=>({...r,store:catalog.find(s=>s.id===r.id)})).filter(r=>r.store),unknown=rows.length-known.length;
    main.innerHTML=`<section class="page-heading"><h1>${t('title')}</h1><p>${t('note')}</p></section><div class="notebook-tools"><button type="button" class="button secondary" data-recent-prepare ${!YM_PERSONAL.personalWritesSupported()||raw===null&&!error||raw==='[]'?'disabled':''}>${t('clear')}</button><a class="button quiet" href="/#saved">${t('saved')}</a><a class="button quiet" href="/">${t('discover')}</a></div><p id="recent-status" role="${error?'alert':'status'}" aria-live="polite">${error?t('unreadable'):!YM_PERSONAL.personalWritesSupported()?t('lockRequired'):message}</p>${preview?`<section class="panel recent-confirm"><p>${t('confirm')}</p><button type="button" class="button secondary" data-recent-apply>${t('apply')}</button><button type="button" class="button quiet" data-recent-cancel>${t('cancel')}</button></section>`:''}${unknown?`<p class="notice">${unknown}: ${t('unknown')}</p>`:''}<div class="recent-list">${known.map(r=>`<article class="panel"><h2><a href="/s/${esc(r.id)}">${esc(r.store.name[cfg.lang()]||r.store.name.ja)}</a></h2>${cfg.lang()!=='ja'?`<p class="ja-name">${esc(r.store.name.ja)}</p>`:''}<p class="muted small">${t('viewed')}: <time datetime="${esc(r.viewedAt)}">${esc(new Intl.DateTimeFormat(cfg.lang(),{dateStyle:'medium',timeStyle:'short'}).format(new Date(r.viewedAt)))}</time></p></article>`).join('')||(!error?`<div class="empty">${t('empty')}</div>`:'')}</div>`;
  }
  document.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!cfg||!b)return;
    if((b.hasAttribute('data-recent-prepare')||b.hasAttribute('data-recent-apply'))&&!YM_PERSONAL.personalWritesSupported()){cfg.notice(t('lockRequired'));return;}
    if(b.hasAttribute('data-recent-prepare')){try{previewRaw=localStorage.getItem(key);preview=true;message='';refresh();}catch{message=t('failed');refresh();}}
    if(b.hasAttribute('data-recent-cancel')){preview=false;message='';refresh();}
    if(b.hasAttribute('data-recent-apply'))await YM_PERSONAL.withPersonalLock(async()=>{
      try{if(localStorage.getItem(key)!==previewRaw){message=t('changed');preview=false;refresh();return;}localStorage.setItem(key,'[]');preview=false;message=t('cleared');rev++;refresh();}catch{message=t('failed');preview=false;refresh();}
    });
  });
  window.addEventListener('storage',e=>{if(!cfg||!['ym-recent-v1',null].includes(e.key))return;if(preview){preview=false;message=t('changed');}read();rev++;refresh();});
  window.YM_RECENT={setup:c=>{cfg=c;read();},record,render,link,words,revision:()=>rev};
})();

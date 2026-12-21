'use strict';
(() => {
 const words={
  detailTitle:['原文をコピー','원문 복사','Copy original text'],
  japaneseName:['日本語の店名','일본어 원명','Japanese original name'],
  japaneseAddress:['登録住所（日本語）','등록 주소(일본어)','Listed address (Japanese)'],
  copyName:['店名をコピー','원명 복사','Copy original name'],copyAddress:['住所をコピー','주소 복사','Copy address'],
  unknown:['日本語の登録情報は未確認です。住所を推測して表示しません。','일본어 등록 정보가 미확인입니다. 주소를 추측해 표시하지 않습니다.','Japanese listed information is unverified. No address is invented.'],
  note:['掲載された原文をそのままコピーします。来店前に公式情報をご確認ください。','등록된 원문을 그대로 복사합니다. 방문 전 공식 정보를 확인하세요.','Copies the listed original text. Check official information before visiting.'],
  copiedName:['日本語の店名をコピーしました','일본어 원명을 복사했어요','Japanese original name copied'],
  copiedAddress:['登録住所をコピーしました','등록 주소를 복사했어요','Listed address copied'],
  copyFailed:['自動コピーできません。原文を選択しました。端末のコピー操作を使ってください。','자동 복사를 못했어요. 원문을 선택했습니다. 기기의 복사 기능을 사용하세요.','Automatic copy failed. The original text is selected. Use your device’s Copy action.'],
  noValue:['コピーできる登録情報がありません。','복사할 등록 정보가 없어요.','No listed text is available to copy.']
 };
 Object.assign(words,{"filterTitle":["検索条件のリンク","검색 조건 링크","Search condition link"],"copyFilters":["条件リンクをコピー","조건 링크 복사","Copy search link"],"shareFilters":["条件リンクを共有","조건 링크 공유","Share search link"],"filterNote":["公開の検索条件だけを含みます。メモ・個人記録・お気に入りIDは含みません。お気に入り条件は受け取った端末の一覧を使います。","공개 검색 조건만 포함하며 메모·개인 기록·즐겨찾기 ID는 넣지 않습니다. 즐겨찾기 조건은 받는 기기의 목록을 사용합니다.","Only public search conditions are included. No notes, personal records or favorite IDs. Favorite filtering uses the recipient’s own list."],"localNote":["localhostのリンクは同じ端末用です。他の端末や外部からのアクセスは保証されません。","localhost 링크는 같은 기기용입니다. 다른 기기나 외부 접속은 보장하지 않습니다.","This localhost link is for this device. Access from another device or outside is not guaranteed."],"accessNote":["現在アクセス中のアドレスを使います。他の端末からのアクセスは保証されません。","현재 접속 주소를 사용합니다. 다른 기기에서의 접속은 보장하지 않습니다.","Uses the current address. Access from other devices is not guaranteed."],"shareUnavailable":["このブラウザでは共有を利用できません。リンクをコピーしてください。","이 브라우저는 공유를 지원하지 않습니다. 링크 복사를 사용하세요.","Sharing is unavailable in this browser. Copy the link instead."],"linkLabel":["条件リンク（公開検索だけ）","조건 링크(공개 검색만)","Condition link (public search only)"],"copiedFilters":["現在の検索条件リンクをコピーしました","현재 검색 조건 링크를 복사했어요","Current search condition link copied"],"sharedFilters":["共有画面の操作が完了しました。配信状況は確認できません。","공유창의 처리가 끝났습니다. 전달 여부는 확인할 수 없습니다.","The share dialog completed. Delivery is not verified."],"shareCancelled":["共有をキャンセルしました。コピーは行っていません。","공유를 취소했어요. 복사는 실행하지 않았습니다.","Sharing cancelled. Nothing was copied."],"shareFailed":["共有できません。リンクを選択しました。コピーしてお使いください。","공유하지 못했어요. 링크를 선택했습니다. 복사해서 사용하세요.","Could not share. The link is selected for manual copying."],"linkCopyFailed":["自動コピーできません。選択したリンクを端末のコピー操作でコピーしてください。","자동 복사를 못했어요. 선택된 링크를 기기의 복사 기능으로 복사하세요.","Automatic copy failed. Use your device’s Copy action on the selected link."],"conditionsChanged":["条件が変わりました。最新のリンクが必要ならボタンをもう一度押してください。","조건이 바뀌었어요. 최신 링크가 필요하면 버튼을 다시 눌러 주세요.","Conditions changed. Press the button again for the latest link."],"linkUnavailable":["このアドレスでは共有リンクを作成できません。","이 주소에서는 공유 링크를 만들 수 없어요.","A share link cannot be created for this address."]});
 let cfg=null;
 const t=k=>words[k][({ja:0,ko:1,en:2})[cfg?.lang()||'ja']];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
 function publicFields(store){
  const text=v=>typeof v==='string'?v.trim():'';
  const name=text(store?.name?.ja);let address=text(store?.address?.ja);
  if(/^(?:住所|所在地|詳細住所)?(?:は)?(?:未確認|不明|確認中|情報なし)(?:[（(].*)?$/u.test(address))address='';
  return{name,address};
 }
 async function copyText(text){
  if(typeof text!=='string'||!text.trim()||text.length>4096)return{ok:false,reason:'empty'};
  if(typeof navigator.clipboard?.writeText!=='function')return{ok:false,reason:'unavailable'};
  try{await navigator.clipboard.writeText(text);return{ok:true};}catch{return{ok:false,reason:'denied'};}
 }
 function field(store,kind,value){const id='copy-'+kind+'-'+store.id;return `<div class="public-copy-field"><label for="${esc(id)}">${t(kind==='name'?'japaneseName':'japaneseAddress')}</label>${value?`<textarea id="${esc(id)}" data-public-value="${kind}" rows="2" readonly spellcheck="false">${esc(value)}</textarea>`:`<p class="muted small">${t('unknown')}</p>`}<button type="button" class="button secondary" data-public-copy="${kind}" data-store="${esc(store.id)}" ${value?'':'disabled'}>${t(kind==='name'?'copyName':'copyAddress')}</button></div>`;}
 function detail(store){const values=publicFields(store);return `<section class="section public-copy-panel"><h2>${t('detailTitle')}</h2><p class="muted small">${t('note')}</p>${field(store,'name',values.name)}${field(store,'address',values.address)}<p data-copy-status role="status" aria-live="polite"></p></section>`;}
 let shownFilterUrl=null;
 function searchLink(filters,origin){const base=new URL(origin);if(!['http:','https:'].includes(base.protocol)||base.username||base.password)throw Error('invalid_origin');return new URL(YM_PERSONAL.filterUrl(filters),base.origin).href;}
 async function shareLink(url){
  if(typeof navigator.share!=='function')return{ok:false,reason:'unavailable'};
  const data={title:'YORIMICHI',url};
  try{if(typeof navigator.canShare==='function'&&!navigator.canShare(data))return{ok:false,reason:'unavailable'};await navigator.share(data);return{ok:true};}catch(error){return{ok:false,reason:error?.name==='AbortError'?'cancelled':'denied'};}
 }
 function filterTools(){shownFilterUrl=null;const local=['localhost','127.0.0.1','[::1]','::1'].includes(new URL(cfg.origin()).hostname);return `<section class="filter-share" aria-label="${t('filterTitle')}"><div class="share-buttons"><button type="button" class="button secondary" data-search-copy>${t('copyFilters')}</button><button type="button" class="button quiet" data-search-share ${typeof navigator.share==='function'?'':'disabled'}>${t('shareFilters')}</button></div><p class="muted small">${t('filterNote')}</p><p class="muted small">${t(local?'localNote':'accessNote')}${typeof navigator.share==='function'?'':' '+t('shareUnavailable')}</p><p data-search-status role="status" aria-live="polite"></p><div class="share-link" data-search-fallback hidden><label for="search-link-value">${t('linkLabel')}</label><textarea id="search-link-value" rows="3" readonly spellcheck="false"></textarea></div></section>`;}
 function refreshFilterLink(){const panel=document.querySelector('.filter-share');if(!panel||!shownFilterUrl)return;try{const current=searchLink(cfg.filters(),cfg.origin());if(current!==shownFilterUrl){shownFilterUrl=null;panel.querySelector('[data-search-fallback]').hidden=true;panel.querySelector('#search-link-value').value='';const status=panel.querySelector('[data-search-status]');status.textContent=t('conditionsChanged');status.setAttribute('role','status');}}catch{}}
 async function handleFilter(button){
  const panel=button.closest('.filter-share'),status=panel.querySelector('[data-search-status]'),fallback=panel.querySelector('[data-search-fallback]'),text=panel.querySelector('#search-link-value');let url;
  try{url=searchLink(cfg.filters(),cfg.origin());}catch{status.textContent=t('linkUnavailable');status.setAttribute('role','alert');return;}
  shownFilterUrl=url;text.value=url;fallback.hidden=false;
  const copy=button.hasAttribute('data-search-copy'),result=copy?await copyText(url):await shareLink(url);if(!panel.isConnected)return;
  if(searchLink(cfg.filters(),cfg.origin())!==url){shownFilterUrl=null;fallback.hidden=true;text.value='';status.textContent=t('conditionsChanged');status.setAttribute('role','status');return;}
  status.textContent=t(result.ok?(copy?'copiedFilters':'sharedFilters'):result.reason==='cancelled'?'shareCancelled':copy?'linkCopyFailed':'shareFailed');status.setAttribute('role',result.ok||result.reason==='cancelled'?'status':'alert');
  if(!result.ok&&result.reason!=='cancelled'){text.focus({preventScroll:true});text.select();}
 }
 document.addEventListener('click',async e=>{
  const button=e.target.closest('button');if(!cfg||!button)return;
  if(button.hasAttribute?.('data-search-copy')||button.hasAttribute?.('data-search-share')){await handleFilter(button);return;}
  if(!button.dataset.publicCopy)return;
  const kind=button.dataset.publicCopy;if(!['name','address'].includes(kind))return;
  const store=cfg.catalog().find(s=>s.id===button.dataset.store);if(!store)return;
  const value=publicFields(store)[kind],panel=button.closest('.public-copy-panel'),status=panel.querySelector('[data-copy-status]');
  if(!value){status.textContent=t('noValue');status.setAttribute('role','alert');return;}
  const result=await copyText(value);if(!panel.isConnected)return;
  status.textContent=t(result.ok?(kind==='name'?'copiedName':'copiedAddress'):'copyFailed');status.setAttribute('role',result.ok?'status':'alert');
  if(!result.ok){const text=[...panel.querySelectorAll('[data-public-value]')].find(el=>el.dataset.publicValue===kind);text?.focus({preventScroll:true});text?.select();}
 });
 function mapsSearchUrl(store){
  if(!(store?.kind==='real'||store?.queueEnabled===false))return null;
  const {name,address}=publicFields(store);
  if(!name||!address)return null;
  const url=new URL('https://www.google.com/maps/search/');
  url.searchParams.set('api','1');url.searchParams.set('query',name+' '+address);
  return url.href.length<=2048?url.href:null;
 }
 window.YM_ACTIONS={setup:c=>{cfg=c;},detail,copyText,publicFields,searchLink,shareLink,filterTools,refreshFilterLink,mapsSearchUrl,words};
})();

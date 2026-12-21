'use strict';
((root) => {
  const defaults = { search: '', city: '', category: '', favorites: false, sort: 'default', open: false, booking: '' };
  function cleanFilters(value) {
    const s = value && typeof value === 'object' ? value : {};
    const id = v => typeof v === 'string' && /^[a-z0-9-]{0,80}$/.test(v) ? v : '';
    return { search: typeof s.search === 'string' ? s.search.slice(0,100) : '', city:id(s.city), category:id(s.category), favorites:s.favorites === true, sort:s.sort === 'name' ? 'name' : 'default', open:false, booking:['online','onsite','phone','unknown'].includes(s.booking)?s.booking:'' };
  }
  function restoreFilters(search, saved = {}, forceUrl = false) {
    const p = new URLSearchParams(search);
    if (!forceUrl && !['view','q','city','food','favs','sort','booking'].some(k=>p.has(k))) return cleanFilters(saved);
    return cleanFilters({search:p.get('q')||'',city:p.get('city')||'',category:p.get('food')||'',favorites:p.get('favs')==='1',sort:p.get('sort')||'default',booking:p.get('booking')||''});
  }
  function filterUrl(value) {
    const s=cleanFilters(value), p=new URLSearchParams({view:'discover'});
    for(const [key,v] of [['q',s.search],['city',s.city],['food',s.category],['favs',s.favorites?'1':''],['sort',s.sort==='name'?'name':''],['booking',s.booking]]) if(v)p.set(key,v);
    return '/?'+p.toString();
  }
  root.YM_PERSONAL = {defaults,cleanFilters,restoreFilters,filterUrl};
})(globalThis);
((root)=>{
 const core=root.YM_PERSONAL;
 const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
 const validId=id=>typeof id==='string'&&/^[a-z0-9-]{1,100}$/.test(id);
 function records(input){
  if(!plain(input)||Object.keys(input).length>1000)throw new Error('invalid_backup');
  const out={};
  for(const [id,r] of Object.entries(input)){
   if(!validId(id)||!plain(r)||typeof r.note!=='string'||r.note.length>2000||typeof r.planned!=='boolean'||typeof r.date!=='string'||(r.date&&!/^\d{4}-\d{2}-\d{2}$/.test(r.date)))throw new Error('invalid_backup');
   if(r.date&&new Date(r.date+'T00:00:00Z').toISOString().slice(0,10)!==r.date)throw new Error('invalid_backup');
   out[id]={note:r.note,planned:r.planned,date:r.planned?r.date:'',updatedAt:typeof r.updatedAt==='string'?r.updatedAt.slice(0,40):''};
  }return out;
 }
 function visitMarks(input){
  if(!plain(input)||Object.keys(input).length>1000)throw Error('invalid_backup');const out={};
  for(const [id,r]of Object.entries(input)){if(!validId(id)||!plain(r)||r.completed!==true||typeof r.markedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(r.markedAt)||!Number.isFinite(Date.parse(r.markedAt))||new Date(r.markedAt).toISOString()!==r.markedAt)throw Error('invalid_backup');out[id]={completed:true,markedAt:r.markedAt};}return out;
 }
 function favoriteIds(input){if(!Array.isArray(input)||input.length>1000||!input.every(validId))throw Error('invalid_favorites');return [...new Set(input)];}
 function validateBackup(input){
  if(!plain(input)||input.app!=='yorimichi-personal'||![1,2].includes(input.version)||!Array.isArray(input.favorites)||input.favorites.length>1000||!input.favorites.every(validId)||(input.version===1&&input.visits!==undefined))throw new Error('invalid_backup');
  return {app:input.app,version:2,favorites:favoriteIds(input.favorites),records:records(input.records),visits:visitMarks(input.version===1?{}:input.visits)};
 }
 function mergeBackup(current,incoming){const a=validateBackup(current),b=validateBackup(incoming);return validateBackup({app:a.app,version:2,favorites:[...new Set([...a.favorites,...b.favorites])],records:{...b.records,...a.records},visits:{...b.visits,...a.visits}});}
 Object.assign(core,{records,favoriteIds,visitMarks,validateBackup,mergeBackup});
})(globalThis);
((root)=>{
 function cleanCompare(value){return [...new Set((Array.isArray(value)?value:[]).filter(id=>typeof id==='string'&&/^real-[a-z0-9-]{1,95}$/.test(id)))].slice(0,3);}
 function toggleCompare(value,id){const ids=cleanCompare(value);if(!/^real-[a-z0-9-]{1,95}$/.test(id))return{ids,full:false};if(ids.includes(id))return{ids:ids.filter(x=>x!==id),full:false};if(ids.length===3)return{ids,full:true};return{ids:[...ids,id],full:false};}
 Object.assign(root.YM_PERSONAL,{cleanCompare,toggleCompare});
})(globalThis);
((root)=>{
 const normalizeSearch=v=>String(v??'').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,' ').trim();
 const matchesQuery=(words,q)=>{const text=normalizeSearch(words);return normalizeSearch(q).split(' ').filter(Boolean).every(term=>text.includes(term));};
 Object.assign(root.YM_PERSONAL,{normalizeSearch,matchesQuery});
})(globalThis);
((root)=>{
 function personalWritesSupported(){return typeof navigator!=='undefined'&&typeof navigator.locks?.request==='function';}
 async function withPersonalLock(task,{readOnly=false}={}){
  if(personalWritesSupported())return navigator.locks.request('ym-personal-write-v1',task);
  if(readOnly)return task();
  const error=new Error('personal_lock_unavailable');error.code='personal_lock_unavailable';throw error;
 }
 Object.assign(root.YM_PERSONAL,{withPersonalLock,personalWritesSupported});
})(globalThis);
((root)=>{
 const validRecentId=id=>typeof id==='string'&&/^real-[a-z0-9-]{1,95}$/.test(id);
 function readRecent(value){
  if(!Array.isArray(value)||value.length>30)throw Error('invalid_recent');
  const seen=new Set();
  return value.map(r=>{if(!r||typeof r!=='object'||Array.isArray(r)||!validRecentId(r.id)||seen.has(r.id)||typeof r.viewedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(r.viewedAt)||!Number.isFinite(Date.parse(r.viewedAt))||new Date(r.viewedAt).toISOString()!==r.viewedAt)throw Error('invalid_recent');seen.add(r.id);return{id:r.id,viewedAt:r.viewedAt};});
 }
 function pushRecent(value,id,viewedAt){if(!validRecentId(id))throw Error('invalid_recent');const item=readRecent([{id,viewedAt}])[0];return[item,...readRecent(value).filter(r=>r.id!==id)].slice(0,30);}
 Object.assign(root.YM_PERSONAL,{readRecent,pushRecent});
})(globalThis);
((root)=>{
 const modes=['all','favorites','plans','completed','notes'],sorts=['updated','name','date'];
 function savedView(value){if(!value||typeof value!=='object'||Array.isArray(value)||value.version!==1||!modes.includes(value.mode)||!sorts.includes(value.sort)||typeof value.search!=='string'||value.search.length>100)throw Error('invalid_saved_view');return{version:1,mode:value.mode,search:value.search,sort:value.sort};}
 function savedPlaces(catalog,records,visits,favorites,view,lang='ja',extra=()=> ''){
  const ids=new Set([...favorites,...Object.keys(records),...Object.keys(visits)]),base=catalog.filter(s=>ids.has(s.id));
  const r=id=>records[id]||{},done=id=>visits[id]?.completed===true;
  const values=x=>typeof x==='string'?[x]:x&&typeof x==='object'?Object.values(x):[];
  const rows=base.filter(s=>(view.mode==='all'||view.mode==='favorites'&&favorites.includes(s.id)||view.mode==='plans'&&r(s.id).planned&&!done(s.id)||view.mode==='completed'&&done(s.id)||view.mode==='notes'&&r(s.id).note)&&root.YM_PERSONAL.matchesQuery([...values(s.name),...values(s.area),...values(s.address),...values(s.description),s.city,s.category,extra(s),r(s.id).note].join(' '),view.search));
  const collator=new Intl.Collator(lang,{numeric:true,sensitivity:'base'}),label=s=>s.name[lang]||s.name.ja;
  const stamp=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(value)?Date.parse(value)||0:0;
  const edited=id=>Math.max(stamp(r(id).updatedAt),stamp(visits[id]?.markedAt));
  const date=id=>r(id).planned&&!done(id)&&r(id).date?r(id).date:'9999-12-31';
  rows.sort((a,b)=>(view.sort==='updated'?edited(b.id)-edited(a.id):view.sort==='date'?date(a.id).localeCompare(date(b.id)):0)||collator.compare(label(a),label(b))||a.id.localeCompare(b.id));
  return{rows,total:base.length};
 }
 Object.assign(root.YM_PERSONAL,{savedView,savedPlaces});
})(globalThis);
((root)=>{function readCompare(value){if(!Array.isArray(value)||value.length>3||value.some(id=>typeof id!=='string'||!/^real-[a-z0-9-]{1,95}$/.test(id))||new Set(value).size!==value.length)throw Error('invalid_compare');return [...value];}root.YM_PERSONAL.readCompare=readCompare;})(globalThis);

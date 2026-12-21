import {test} from 'node:test';import assert from 'node:assert/strict';import './public/personal-core.js';
const c=globalThis.YM_PERSONAL;
test('all discovery filters round-trip in the URL and storage shape',()=>{
 const s={search:'京都 カフェ & 커피',city:'kyoto',category:'cafe',favorites:true,sort:'name',open:false,booking:'online'};
 assert.deepEqual(c.restoreFilters(c.filterUrl(s).split('?')[1],{}),s);
 assert.deepEqual(c.restoreFilters('',s),s);
});
test('explicit empty URL overrides saved filters without reviving stale selections',()=>{
 assert.deepEqual(c.restoreFilters('?view=discover',{city:'tokyo',favorites:true}),c.defaults);
 assert.deepEqual(c.restoreFilters('',{city:'tokyo'},true),c.defaults);
});
test('booking filter survives shared URLs and rejects invalid or stale values',()=>{
 for(const booking of ['online','onsite','phone','unknown']) {
  const filters=c.cleanFilters({booking,city:'yokohama'});
  assert.equal(c.restoreFilters(c.filterUrl(filters).split('?')[1],{}).booking,booking);
 }
 assert.equal(c.cleanFilters({booking:'<script>'}).booking,'');
 assert.equal(c.restoreFilters('?booking=onsite',{city:'tokyo',booking:'online'}).booking,'onsite');
 assert.equal(c.restoreFilters('?view=discover&city=sendai',{booking:'online'}).booking,'');
 assert.equal(c.restoreFilters('',{booking:'onsite'}).booking,'onsite');
});
test('invalid and legacy values are sanitized, never sample/open-only state',()=>{
 const s=c.cleanFilters({city:'<bad>',category:7,sort:'short',favorites:'true',open:true,search:'a'.repeat(200)});
 assert.equal(s.city,'');assert.equal(s.category,'');assert.equal(s.search.length,100);assert.equal(s.open,false);assert.equal(s.sort,'default');assert.equal(s.favorites,false);
 assert.equal(c.restoreFilters('',{city:'osaka'}).city,'osaka');
});
const backup=(records={},favorites=[])=>({app:'yorimichi-personal',version:1,records,favorites});
const rec=(note='hello')=>({note,planned:true,date:'2026-11-05',updatedAt:''});
test('versioned personal backups validate without executable HTML interpretation',()=>{
 const b=c.validateBackup(backup({'real-one':rec('<img src=x onerror=alert(1)>')},['real-one','real-one']));assert.equal(b.favorites.length,1);assert.ok(b.records['real-one'].note.startsWith('<img'));
});
test('merge preserves existing notes and all existing favorites',()=>{
 const m=c.mergeBackup(backup({'real-one':rec('current')},['real-one']),backup({'real-one':rec('older'),'real-two':rec('new')},['real-two']));assert.equal(m.records['real-one'].note,'current');assert.equal(m.records['real-two'].note,'new');assert.deepEqual(m.favorites,['real-one','real-two']);
});
test('invalid file versions, prototype keys, excessive notes and dates reject atomically',()=>{
 for(const b of [{...backup(),version:9},backup({'real-one':rec('a'.repeat(2001))}),backup({'real-one':{...rec(),date:'2026-02-30'}}),JSON.parse('{"app":"yorimichi-personal","version":1,"favorites":[],"records":{"__proto__":{"note":"x","planned":false,"date":""}}}')])assert.throws(()=>c.validateBackup(b));
});
test('comparison toggles are capped at three unique real venues',()=>{let ids=[];for(const id of ['real-a','real-b','real-c'])ids=c.toggleCompare(ids,id).ids;assert.equal(c.toggleCompare(ids,'real-d').full,true);assert.deepEqual(c.toggleCompare(ids,'real-d').ids,ids);assert.deepEqual(c.toggleCompare(ids,'real-b').ids,['real-a','real-c']);assert.deepEqual(c.cleanCompare(['real-a','real-a','sample','<bad>']),['real-a']);});
test('search supports full-width letters, mixed languages and independent tokens',()=>{assert.ok(c.matchesQuery('Ginza 銀座 ramen 라멘 東京 도쿄','ＧＩＮＺＡ 라멘'));assert.ok(c.matchesQuery('京都 本店 coffee コーヒー','コーヒー 京都'));assert.equal(c.matchesQuery('Osaka sushi','Tokyo sushi'),false);});
test('combined import limits reject before mutation rather than corrupting next reload',()=>{const many=Object.fromEntries(Array.from({length:1000},(_,i)=>['real-'+i,rec('existing')]));const a=backup(many),b=backup({'real-extra':rec('new')});assert.throws(()=>c.mergeBackup(a,b));assert.equal(Object.keys(a.records).length,1000);const favs=Array.from({length:1000},(_,i)=>'real-'+i);assert.throws(()=>c.mergeBackup(backup({},favs),backup({},['real-extra'])));});

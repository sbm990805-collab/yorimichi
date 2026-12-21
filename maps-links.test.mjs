import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {catalog} from './catalog.mjs';
const context={window:{},document:{addEventListener(){}},URL};
vm.runInNewContext(await fs.readFile(new URL('./public/local-actions.js',import.meta.url),'utf8'),context);
const {mapsSearchUrl}=context.window.YM_ACTIONS;
test('every actual branch can open Maps with its Japanese name and listed address',()=>{
  for(const store of catalog){
    const u=new URL(mapsSearchUrl(store));
    assert.equal(u.origin,'https://www.google.com');assert.equal(u.pathname,'/maps/search/');
    assert.equal(u.searchParams.get('api'),'1');
    assert.ok(u.searchParams.get('query').includes(store.name.ja));
    assert.ok(u.searchParams.get('query').includes(store.address.ja.trim()));
    assert.equal([...u.searchParams.keys()].sort().join(','),'api,query');
    assert.ok(u.href.length<=2048);
  }
});
test('photo lookup never includes private notes, credentials or a supplied external URL',()=>{
  const store={kind:'real',name:{ja:'店名 & 別館 #1'},address:{ja:'東京都 1-2-3'},note:'PRIVATE-NOTE',phone:'PRIVATE-PHONE',owner:'PRIVATE-OWNER',mapsUrl:'https://user:pass@example.test/'};
  const u=new URL(mapsSearchUrl(store));
  assert.equal(u.searchParams.get('query'),'店名 & 別館 #1 東京都 1-2-3');
  assert.ok(!u.href.includes('PRIVATE'));assert.equal(u.username,'');assert.equal(u.password,'');
});
test('fictional venues and missing or unknown Japanese addresses have no deceptive Maps link',()=>{
  for(const store of [null,{kind:'sample',name:{ja:'Sample'},address:{ja:'Tokyo'}},{kind:'real',name:{ja:'Store'}},{kind:'real',name:{ja:'Store'},address:{ja:'未確認'}}])assert.equal(mapsSearchUrl(store),null);
});

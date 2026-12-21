import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const PLACES_ENDPOINT='https://places.googleapis.com/v1/places:searchText';
export const PLACES_MIN_RATING=3.8;
export const GOOGLE_REQUEST_MIN_RATING=3.5;
export const PLACES_MAX_RESULTS=60;
export const PLACES_FIELD_MASK=['places.id','places.displayName','places.formattedAddress','places.addressComponents','places.rating','places.userRatingCount','places.businessStatus','places.googleMapsUri','places.attributions','nextPageToken'].join(',');
export const PLACES_CUISINES={ramen:'ラーメン',sukiyaki:'すき焼き',okonomiyaki:'お好み焼き',donburi:'丼',sushi:'寿司',yakiniku:'焼肉',udon:'うどん',soba:'そば',tonkatsu:'とんかつ',teishoku:'定食',curry:'カレー',cafe:'カフェ',tempura:'天ぷら'};
const ERROR_STATUS={places_disabled:503,places_limit_zero:503,places_policy_required:503,places_policy_missing:503,places_missing_key:503,places_configuration_invalid:503,places_invalid_request:400,places_request_limit:429,places_usage_unavailable:503,places_timeout:504,places_auth_failed:502,places_upstream_rate_limited:429,places_upstream_unavailable:502,places_invalid_response:502,places_cursor_expired:410,places_search_busy:409,places_search_limit:409};
export class PlacesError extends Error{constructor(code,retryAfter=0){super(Object.hasOwn(ERROR_STATUS,code)?code:'places_upstream_unavailable');this.code=this.message;this.status=ERROR_STATUS[this.code];this.retryAfter=Math.min(60,Math.max(0,Math.ceil(retryAfter)||0));}}
export function publicPlacesError(error){const code=error instanceof PlacesError&&Object.hasOwn(ERROR_STATUS,error.code)?error.code:'places_upstream_unavailable';return{status:ERROR_STATUS[code],body:{error:code,...(error instanceof PlacesError&&error.retryAfter?{retryAfterSeconds:error.retryAfter}:{})}};}
export function safePublicUrl(value,{googleOnly=false}={}){try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return null;if(googleOnly&&!['www.google.com','google.com','maps.google.com','maps.app.goo.gl'].includes(u.hostname))return null;return u.href;}catch{return null;}}
const closed=(reason)=>({ready:false,reason,limit:0,timeoutMs:8000,maxPages:3,key:null,termsUrl:null,privacyUrl:null});
export function readPlacesConfig(env={}){
 // Deliberately do not read even the dedicated key until every opt-in gate is open.
 if(env.YORIMICHI_PLACES_ENABLED!=='true')return closed('places_disabled');
 const rawLimit=env.YORIMICHI_PLACES_REQUEST_LIMIT??'0',limit=Number(rawLimit);
 if(!/^\d+$/.test(String(rawLimit))||!Number.isSafeInteger(limit)||limit>1000000)return closed('places_configuration_invalid');
 if(limit===0)return closed('places_limit_zero');
 if(env.YORIMICHI_PLACES_POLICY_REVIEWED!=='true')return closed('places_policy_required');
 const termsUrl=safePublicUrl(env.YORIMICHI_PLACES_TERMS_URL),privacyUrl=safePublicUrl(env.YORIMICHI_PLACES_PRIVACY_URL);
 if(!termsUrl||!privacyUrl)return closed('places_policy_missing');
 const timeoutMs=Number(env.YORIMICHI_PLACES_TIMEOUT_MS??8000),maxPages=Number(env.YORIMICHI_PLACES_MAX_PAGES??3);
 if(!Number.isInteger(timeoutMs)||timeoutMs<10||timeoutMs>15000||!Number.isInteger(maxPages)||maxPages<1||maxPages>3)return closed('places_configuration_invalid');
 const key=env.YORIMICHI_GOOGLE_PLACES_API_KEY;
 if(typeof key!=='string'||!key.trim()||key.length>512||/[\r\n]/.test(key))return closed('places_missing_key');
 return{ready:true,reason:null,limit,timeoutMs,maxPages,key:key.trim(),termsUrl,privacyUrl};
}
export function normalizePlacesQuery(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw new PlacesError('places_invalid_request');
 const text=(s,max)=>{if(typeof s!=='string')throw new PlacesError('places_invalid_request');const v=s.normalize('NFKC').replace(/\s+/g,' ').trim();if(!v||v.length>max||/[\u0000-\u001f\u007f]/.test(v))throw new PlacesError('places_invalid_request');return v;};
 const region=text(value.region,80),category=value.category;
 if(!Object.hasOwn(PLACES_CUISINES,category)&&category!=='custom')throw new PlacesError('places_invalid_request');
 const cuisine=category==='custom'?text(value.cuisine,60):PLACES_CUISINES[category];
 const kind=category==='cafe'?'cafe':category==='custom'&&value.kind==='cafe'?'cafe':'restaurant';
 const language=['ja','ko','en'].includes(value.language)?value.language:null;if(!language)throw new PlacesError('places_invalid_request');
 return{region,category,cuisine,kind,language};
}
export function makePlacesRequest(query,pageToken){return{textQuery:`${query.region} ${query.cuisine} 日本`,languageCode:query.language,regionCode:'JP',includedType:query.kind,strictTypeFiltering:true,includePureServiceAreaBusinesses:false,minRating:GOOGLE_REQUEST_MIN_RATING,pageSize:20,rankPreference:'RELEVANCE',locationRestriction:{rectangle:{low:{latitude:20,longitude:122},high:{latitude:46,longitude:154}}},...(pageToken?{pageToken}:{})};}
export function filterPlacesPage(places,seen=new Set()){
 const results=[],excluded={unrated:0,belowRating:0,outsideJapan:0,duplicate:0,invalid:0};
 for(const p of places){
  if(!p||typeof p.id!=='string'||!p.id||p.id.length>256){excluded.invalid++;continue;}
  if(seen.has(p.id)){excluded.duplicate++;continue;}seen.add(p.id);
  if(typeof p.rating!=='number'||!Number.isFinite(p.rating)||p.rating<0||p.rating>5){excluded.unrated++;continue;}
  if(p.rating<PLACES_MIN_RATING){excluded.belowRating++;continue;}
  const country=Array.isArray(p.addressComponents)?p.addressComponents.find(x=>Array.isArray(x?.types)&&x.types.includes('country'))?.shortText:null;
  if(country!=='JP'){excluded.outsideJapan++;continue;}
  const mapsUrl=safePublicUrl(p.googleMapsUri,{googleOnly:true});
  if(typeof p.displayName?.text!=='string'||!p.displayName.text.trim()||!mapsUrl){excluded.invalid++;continue;}
  const businessStatus=['OPERATIONAL','CLOSED_TEMPORARILY','CLOSED_PERMANENTLY'].includes(p.businessStatus)?p.businessStatus:'UNKNOWN';
  results.push({source:'google_places',placeId:p.id,name:p.displayName.text,address:typeof p.formattedAddress==='string'?p.formattedAddress:'',rating:p.rating,reviewCount:Number.isSafeInteger(p.userRatingCount)&&p.userRatingCount>=0?p.userRatingCount:null,businessStatus,mapsUrl,attributions:(Array.isArray(p.attributions)?p.attributions:[]).filter(a=>typeof a?.provider==='string'&&a.provider).map(a=>({provider:a.provider,url:safePublicUrl(a.providerUri)}))});
 }
 return{results,excluded};
}
export class FilePlacesUsage{
 constructor(file){this.file=file;}
 async read(){try{const v=JSON.parse(await fs.readFile(this.file,'utf8'));if(v?.version!==1||!Number.isSafeInteger(v.used)||v.used<0)throw Error();return v.used;}catch(e){if(e.code==='ENOENT')return 0;throw new PlacesError('places_usage_unavailable');}}
 async reserve(limit){
  await fs.mkdir(path.dirname(this.file),{recursive:true,mode:0o700});let lock;
  // Fail closed on contention/stale locks, never reset the counter on restart.
  try{lock=await fs.open(this.file+'.lock','wx',0o600);}catch{throw new PlacesError('places_usage_unavailable');}
  let tmp;
  try{const used=await this.read();if(used>=limit)throw new PlacesError('places_request_limit');tmp=this.file+'.tmp-'+randomBytes(8).toString('hex');await fs.writeFile(tmp,JSON.stringify({version:1,used:used+1}),{flag:'wx',mode:0o600});await fs.rename(tmp,this.file);return used+1;}
  catch(e){if(e instanceof PlacesError)throw e;throw new PlacesError('places_usage_unavailable');}
  finally{if(tmp)await fs.rm(tmp,{force:true}).catch(()=>{});await lock.close();await fs.rm(this.file+'.lock',{force:true});}
 }
}
export class MemoryPlacesUsage{
 constructor(){this.used=0;}
 async read(){return this.used;}
 async reserve(limit){if(this.used>=limit)throw new PlacesError('places_request_limit');return ++this.used;}
}
export function createPlacesService({env={},fetchImpl,usage=new MemoryPlacesUsage(),clock=()=>Date.now(),mode='live',contextLimit=50}={}){
 const config=readPlacesConfig(env),contexts=new Map();let authFailed=false,cooldownUntil=0,lastSuccessAt=null;
 const prune=()=>{for(const[id,c]of contexts)if(!c.busy&&c.expires<=clock())contexts.delete(id);};
 const reaper=config.ready?setInterval(prune,30000):null;reaper?.unref?.();
 const publicStatus=async()=>{
  prune();
  if(!config.ready){let used=null;try{used=await usage.read();}catch{}return{ready:false,reason:config.reason,connection:'not_connected',mode:'disabled',requestLimit:0,used,remaining:0,minRating:3.8,providerMinRating:3.5,maxResults:60,maxPages:3,timeoutMs:8000,termsUrl:null,privacyUrl:null};}
  let used;try{used=await usage.read();}catch{return{ready:false,reason:'places_usage_unavailable',connection:'not_connected',mode,requestLimit:config.limit,used:null,remaining:0};}
  const reason=authFailed?'places_auth_failed':cooldownUntil>clock()?'places_upstream_rate_limited':used>=config.limit?'places_request_limit':null;
  return{ready:!reason,reason,connection:reason?'not_connected':lastSuccessAt?'response_received':'not_verified',lastSuccessAt,mode,requestLimit:config.limit,used,remaining:Math.max(0,config.limit-used),minRating:3.8,providerMinRating:3.5,maxResults:60,maxPages:config.maxPages,timeoutMs:config.timeoutMs,termsUrl:config.termsUrl,privacyUrl:config.privacyUrl};
 };
 async function callGoogle(request){
  const controller=new AbortController();let timer;
  try{return await Promise.race([(async()=>{
   const response=await fetchImpl(PLACES_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':config.key,'X-Goog-FieldMask':PLACES_FIELD_MASK},body:JSON.stringify(request),signal:controller.signal,credentials:'omit',cache:'no-store'});
   if(!response.ok){if(response.status===401||response.status===403){authFailed=true;throw new PlacesError('places_auth_failed');}if(response.status===429){const retry=Math.min(60,Math.max(1,Number(response.headers?.get?.('retry-after'))||10));cooldownUntil=clock()+retry*1000;throw new PlacesError('places_upstream_rate_limited',retry);}throw new PlacesError('places_upstream_unavailable');}
   const data=await response.json();
   if(!data||typeof data!=='object'||Array.isArray(data)||data.places!==undefined&&!Array.isArray(data.places)||(data.places?.length||0)>20||JSON.stringify(data).includes(config.key))throw new PlacesError('places_invalid_response');
   return data;
  })(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new PlacesError('places_timeout'));},config.timeoutMs);})]);}
  catch(e){if(e instanceof PlacesError)throw e;throw new PlacesError('places_upstream_unavailable');}
  finally{clearTimeout(timer);}
 }
 async function search(input){
  if(!config.ready)throw new PlacesError(config.reason);
  if(typeof fetchImpl!=='function')throw new PlacesError('places_configuration_invalid');
  if(authFailed)throw new PlacesError('places_auth_failed');if(cooldownUntil>clock())throw new PlacesError('places_upstream_rate_limited',(cooldownUntil-clock())/1000);
  prune();let context,id;
  if(input&&Object.hasOwn(input,'cursor')){if(typeof input.cursor!=='string'||!/^[a-f0-9]{32}$/.test(input.cursor))throw new PlacesError('places_cursor_expired');id=input.cursor;context=contexts.get(id);if(!context||context.expires<=clock())throw new PlacesError('places_cursor_expired');}
  else{const query=normalizePlacesQuery(input);if(contexts.size>=contextLimit)throw new PlacesError('places_search_busy');id=randomBytes(16).toString('hex');context={query,seen:new Set(),pages:0,rawCount:0,nextToken:null,tokens:new Set(),expires:clock()+15*60000,busy:false};contexts.set(id,context);}
  if(context.busy)throw new PlacesError('places_search_busy');
  if(context.pages>=config.maxPages||context.rawCount>=60)throw new PlacesError('places_search_limit');
  context.busy=true;
  try{
   const used=await usage.reserve(config.limit); // Count attempts, including errors. No automatic retries.
   const data=await callGoogle(makePlacesRequest(context.query,context.nextToken));
   lastSuccessAt=new Date(clock()).toISOString();
   const places=data.places||[],remaining=60-context.rawCount;
   if(places.length>remaining)throw new PlacesError('places_invalid_response');
   const filtered=filterPlacesPage(places,context.seen);context.pages++;context.rawCount+=places.length;
   if(data.nextPageToken!==undefined&&(typeof data.nextPageToken!=='string'||data.nextPageToken.length>8192))throw new PlacesError('places_invalid_response');
   const token=typeof data.nextPageToken==='string'&&data.nextPageToken?data.nextPageToken:null;
   const loop=token&&context.tokens.has(token);if(token)context.tokens.add(token);context.nextToken=token;context.expires=clock()+15*60000;
   const pageLimit=context.pages>=config.maxPages||context.rawCount>=60,budgetLimit=used>=config.limit;
   const hasMore=!!token&&!loop&&!pageLimit&&!budgetLimit;
   const endReason=loop?'provider_pagination_error':pageLimit?'local_query_limit':budgetLimit&&token?'request_limit':!token?'provider_end':null;
   if(!hasMore)contexts.delete(id);
   return{source:'google_places',mode,queriedAt:new Date(clock()).toISOString(),query:{...context.query},results:filtered.results,excluded:filtered.excluded,pagination:{nextCursor:hasMore?id:null,pagesLoaded:context.pages,rawResultsSeen:context.rawCount,maxResults:60,maxPages:config.maxPages,endReason,hasMore},usage:{used,limit:config.limit,remaining:Math.max(0,config.limit-used)}};
  }catch(e){contexts.delete(id);throw e instanceof PlacesError?e:new PlacesError('places_upstream_unavailable');}
  finally{context.busy=false;}
 }
 return{status:publicStatus,search,close:()=>{if(reaper)clearInterval(reaper);contexts.clear();}};
}

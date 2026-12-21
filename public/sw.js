'use strict';
importScripts('/manifest-data.js');
const CACHE=self.YM_PUBLIC_CACHE;
const ASSETS=self.YM_PUBLIC_ASSETS;
const staticPaths=new Set(ASSETS);
const publicNavigation=p=>p==='/'||p==='/guide'||/^\/s\/real-[a-z0-9-]+$/.test(p)||p==='/credits.html';
self.addEventListener('install',e=>e.waitUntil((async()=>{const cache=await caches.open(CACHE);for(const p of ASSETS){const r=await fetch(new Request(p,{credentials:'omit',cache:'reload'}));if(!r.ok)throw Error('public_asset_unavailable');await cache.put(p,r);}await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('ym-public-')&&key!==CACHE)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('message',e=>{if(e.data?.type==='YM_PUBLIC_VERSION')e.ports?.[0]?.postMessage({cache:CACHE});});
self.addEventListener('fetch',e=>{
 const req=e.request,u=new URL(req.url);
 // Never intercept or cache API, personal queue, staff data or non-GET writes.
 if(req.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/'))return;
 if(u.pathname==='/manifest.json'){e.respondWith(Promise.resolve(new Response(JSON.stringify(self.YM_PWA_MANIFEST),{headers:{'Content-Type':'application/manifest+json; charset=utf-8','Cache-Control':'no-store'}})));return;}
 if(req.mode==='navigate'){
  e.respondWith((async()=>{if(publicNavigation(u.pathname)){const cached=await(await caches.open(CACHE)).match(u.pathname==='/credits.html'?'/credits.html':'/index.html');if(cached)return cached;}try{const r=await fetch(req);if(r.ok&&publicNavigation(u.pathname)&&u.pathname!='/credits.html'){const cache=await caches.open(CACHE);await cache.put('/index.html',r.clone());}return r;}catch{return (await caches.match(publicNavigation(u.pathname)?(u.pathname==='/credits.html'?'/credits.html':'/index.html'):'/offline.html'))||Response.error();}})());return;
 }
 const media=/^\/media\/[a-zA-Z0-9_.%-]+\.(?:jpg|jpeg|png|webp)$/.test(u.pathname);
 if(!staticPaths.has(u.pathname)&&!media)return;
 e.respondWith((async()=>{const cache=await caches.open(CACHE);const existing=await cache.match(u.pathname);if(existing)return existing;try{const r=await fetch(new Request(u.href,{credentials:'omit',cache:'no-store'}));if(r.ok){await cache.put(u.pathname,r.clone());if(media){const keys=(await cache.keys()).filter(k=>new URL(k.url).pathname.startsWith('/media/'));while(keys.length>32)await cache.delete(keys.shift());}}return r;}catch{return (await cache.match(u.pathname))||Response.error();}})());
});

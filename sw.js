const CACHE='sololab-v1.07-icon6-20261229';
const ASSETS=['./','./index.html','./style.css?v=1.07','./app.js?v=1.07','./stems-core.mjs?v=1.07','./storage.mjs?v=1.07','./eq.mjs?v=1.07','./mobile-audio.mjs?v=1.07','./mobile-worklet.js?v=1.07','./stems-worker.mjs?v=1.07','./manifest.webmanifest','./icons/icon-192-v107a.png','./icons/icon-512-v107a.png','./icons/icon-maskable-v107a.png','./icons/apple-touch-icon-v107a.png','./vendor/wavesurfer.esm.js','./vendor/regions.esm.js','./vendor/WAVESURFER-LICENSE.txt'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>/^sololab-v\d/.test(k)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const req=e.request;if(req.method!=='GET'||new URL(req.url).origin!==self.location.origin)return;
 if(!req.url.startsWith(self.registration.scope))return;
 // Only application assets are cached; imported audio remains explicitly saved in IndexedDB.
 if(req.mode==='navigate'){
   e.respondWith(fetch(req).catch(()=>caches.match('./index.html')));return;
 }
 e.respondWith(caches.match(req).then(r=>r||fetch(req)));
});

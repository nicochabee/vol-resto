const V='vp-v1';const A=['./','index.html','prepa.css?v=1','core.js?v=1','manifest.json','../common/orion.css?v=21','../common/orion-common.js?v=6'];
// Même origine + base de données sur GitHub Pages : réseau d'abord, copie gardée pour le mode hors ligne.
const OK=u=>u.origin===location.origin||u.hostname==='nicochabee.github.io';
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(A).catch(()=>{})));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||!OK(u))return;
e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();caches.open(V).then(x=>x.put(e.request,c))}return r}).catch(()=>caches.match(e.request)))});

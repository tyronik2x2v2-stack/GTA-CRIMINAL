const CACHE = 'neon-district-shell-v3';
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache=await caches.open(CACHE);
    const response=await fetch('/');
    if(!response.ok)throw new Error('Unable to cache app shell');
    const html=await response.clone().text();
    const assets=[...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].map(match=>match[1]);
    await cache.put('/',response);
    const models=['carro','carro_eletrico','taxi','escritorio','hotel','loja_esquina','restaurante','predio_alto','predio_apartamentos','predio_economico','buriti','ipe_amarelo','ponto_onibus','hidrante','semaforo'].map(n=>'/models/city/'+n+'.glb');
    models.push('/models/characters/Casual2_Male.glb','/models/characters/Casual2_Female.glb');
    await cache.addAll(['/manifest.webmanifest','/icon-192.png','/icon-512.png',...assets,...models]);
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('neon-district-shell-') && key !== CACHE).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  const req=event.request, url=new URL(req.url);
  if(req.method!=='GET' || url.origin!==self.location.origin || url.pathname==='/health' || url.pathname==='/sw.js')return;
  event.respondWith(fetch(req).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(req,copy)).catch(()=>{});}return response}).catch(async()=>await caches.match(req) || (req.mode==='navigate' ? await caches.match('/') : Response.error())));
});

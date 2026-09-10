const CACHE='ressnote-v21';
const ASSETS=[
  './',
  'index.html',
  'css/style.css',
  'js/shared/utils.js',
  'js/db.js',
  'js/app.js',
  'js/editor.js',
  'js/explorer.js',
  'js/results.js',
  'js/terminal.js',
  'js/help.js',
  'js/onboard.js',
  'js/projects.js',
  'js/worker/sql.worker.js',
  'js/worker/py.worker.js',
  'vendor/sql-wasm.js',
  'vendor/sql-wasm.wasm',
  'vendor/pyodide.js',
  'vendor/pyodide.asm.js',
  'vendor/pyodide.asm.wasm',
  'vendor/python_stdlib.zip',
  'vendor/pyodide-lock.json',
  'assets/logo.png',
  'assets/logo-256.png',
  'assets/favicon-32.png',
  'assets/favicon-48.png',
  'assets/favicon-64.png',
  'assets/apple-touch-icon.png'
];

self.addEventListener('install',e=>{
  e.waitUntil(
    caches.open(CACHE)
      .then(c=>Promise.allSettled(ASSETS.map(a=>c.add(a))))
      .then(()=>self.skipWaiting())
  );
});

self.addEventListener('activate',e=>{
  e.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==location.origin)return;
  e.respondWith(
    fetch(req,{cache:'reload'}).then(resp=>{
      if(resp&&resp.ok&&resp.type==='basic'){
        const copy=resp.clone();
        caches.open(CACHE).then(c=>c.put(req,copy));
      }
      return resp;
    }).catch(()=>caches.match(req,{ignoreSearch:true}).then(hit=>hit||caches.match('index.html')))
  );
});

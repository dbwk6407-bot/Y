// 기본 프로그램(공개 영역) 오프라인 캐시. 기능·데이터 패키지는 IndexedDB 에서 관리하므로 여기서 다루지 않는다.
const C = 'ct-shell-2.0.5';
const SHELL = ['./', 'index.html', 'store.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'pyodide/pyodide.js', 'pyodide/pyodide.mjs', 'pyodide/pyodide.asm.js', 'pyodide/pyodide.asm.wasm',
  'pyodide/python_stdlib.zip', 'pyodide/pyodide-lock.json', 'ghs/index.html',
  'pyodide/sqlite3-1.0.0-cp313-cp313-pyodide_2025_0_wasm32.whl', 'vendor/dexie.min.js', 'vendor/LICENSE-Dexie.txt'];
self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, {cache: 'reload'})).catch(() => 0))))); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('ct-shell-') && k !== C) await caches.delete(k);
  await self.clients.claim(); })()));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;   // 외부 주소는 건드리지 않음
  const big = u.pathname.includes('/pyodide/');                      // 엔진 파일은 캐시 우선(용량 큼)
  e.respondWith((async () => {
    const c = await caches.open(C), hit = await c.match(r, {ignoreSearch: true});
    if (big && hit) return hit;
    try { const res = await fetch(r); if (res.ok) c.put(r, res.clone()); return res; }
    catch (_) { return hit || (r.mode === 'navigate' && await c.match('index.html')) || new Response('오프라인이며 저장된 파일이 없습니다.', {status: 503}); }
  })());
});

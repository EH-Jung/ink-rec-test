'use strict';
const CACHE = 'inkstudy-app-v1.14.9-01a8a51b1005';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];
const PATHS = new Set(FILES.map((f) => new URL(f, self.location).pathname));
const TAKEN = 'inkstudy-taken', KEY = './taken';
let shown = null;
const taken = () => shown || (shown = caches.open(TAKEN).then((c) => c.match(KEY)).then((r) => (r ? r.text() : ''))
  .then((k) => (k && k !== CACHE ? caches.has(k).then((h) => (h ? k : CACHE)) : CACHE)).catch(() => CACHE));
const drop = (keep) => caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('inkstudy-app-') && !keep.includes(k)).map((k) => caches.delete(k))));
const BUSY = './copying';
let tries = 0;
const whole = (go) => caches.open(CACHE).then((c) => Promise.all([...FILES, BUSY].map((f) => c.match(f))).then((h) => {
  if (h.slice(0, FILES.length).every(Boolean) && !h[FILES.length]) return true;
  const n = CACHE + '-try' + (++tries);
  return caches.open(n).then((s) => s.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))
    .then(() => { if (go && !go()) throw new Error('given up'); return c.put(BUSY, new Response('')); })
    .then(() => Promise.allSettled(FILES.map((f) => s.match(f).then((r) => c.put(f, r)))))
    .then((r) => { if (r.some((x) => x.status === 'rejected')) throw new Error('copy'); c.delete(BUSY).catch(() => false); }))
    .finally(() => { caches.delete(n).catch(() => false); });
}));
function take(go) {
  return whole(go).then(() => taken()).then((k) => {
    if (go && !go()) throw new Error('given up');
    return caches.open(TAKEN).then((c) => c.put(KEY, new Response(CACHE)))
      .then(() => { shown = Promise.resolve(CACHE); if (k !== CACHE) caches.delete(k).catch(() => false); });
  });
}
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(taken().then((k) => (k === CACHE ? take() : self.registration.installing || self.registration.waiting ? null : void drop([CACHE, k]).catch(() => false))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => {
  const to = (d) => e.source && e.source.postMessage({ app: 'inkstudy', ...d });
  if (e.data === 'skipWaiting') self.skipWaiting();
  else if (e.data === 'state') e.waitUntil(taken().then((k) => to({ old: k !== CACHE })));
  else if (e.data === 'approve') {
    let late = false, on = false;
    const run = () => new Promise((ok) => { take(() => on || (on = !late)).then(() => ok(true), () => ok(false)); setTimeout(() => { late = true; if (!on) ok(false); }, 20000); });
    const L = navigator.locks, tell = (p) => p.then((y) => to({ taken: y ? CACHE : false }), () => to({ taken: false }));
    if (!L) { e.waitUntil(tell(run())); return; }
    const ac = new AbortController(), wait = setTimeout(() => ac.abort(), 20000);
    e.waitUntil(Promise.all([tell(L.request('inkstudy-update', { signal: ac.signal }, () => { clearTimeout(wait); return run(); })),
      L.query().then(() => to({ queued: true }), () => to({ queued: true }))]));
  }
});
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || !/^https?:$/.test(u.protocol) || u.origin !== self.location.origin || u.search || !PATHS.has(u.pathname)) return;
  e.respondWith(taken().then((k) => caches.match(u.href, { cacheName: k })).then((hit) => hit || caches.match(u.href, { cacheName: CACHE }))
    .then((hit) => hit || fetch(q)));
});

/* Static-only offline shell. No API interception, telemetry, or user-data caching. */
'use strict';
// Bump this version for every release that changes any precached asset.
// Each version gets an isolated cache; the previous shell stays usable until
// the user explicitly activates an update.
const VERSION = 'co-trader-shell-v4';
const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png',
  '/css/style.css', '/css/redesign.css', '/css/terminal.css', '/fonts/Vazirmatn-Regular.woff2',
  '/js/i18n.js', '/js/fa.js', '/js/storage.js', '/js/offline-store.js', '/js/errors.js', '/js/a11y.js',
  '/js/market.js', '/js/data.js', '/js/agg.js', '/js/settings.js', '/js/journal.js',
  '/js/backtest-sessions.js', '/js/guardrails.js', '/js/coach.js', '/js/academy.js', '/js/drills.js',
  '/js/chart.js', '/js/tools.js', '/js/costs.js', '/js/trade.js', '/js/guess.js', '/js/mistakes.js',
  '/js/skills.js', '/js/prop.js', '/js/program.js', '/js/scenarios.js', '/js/ai.js', '/js/mentor.js',
  '/js/app.js', '/js/settings-ui.js', '/js/workspace.js', '/js/onboarding.js', '/js/pwa.js',
  '/data/manifest.json', '/data/validation-report.json', '/data/btc-5m.json.gz', '/data/btc-1d.json.gz',
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(async cache => {
    const results = await Promise.allSettled(SHELL.map(url => cache.add(new Request(url, {cache: 'reload'}))));
    // Never activate a partial shell: the prior worker/cache remains usable.
    if (results.some(result => result.status === 'rejected')) {
      const failures=results.map((result,index)=>result.status==='rejected'?SHELL[index]:null).filter(Boolean);
      throw new Error('App shell could not be cached completely: '+failures.join(', '));
    }
    // First install can activate immediately. Updates wait for explicit consent.
    if (!self.registration.active) await self.skipWaiting();
  }));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('co-trader-shell-') && key !== VERSION).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) caches.open(VERSION).then(cache => cache.put('/index.html', response.clone()));
      return response;
    }).catch(async () => (await caches.match('/index.html')) || Response.error()));
    return;
  }
  // Immutable/static app resources are cache-first; market-data files are cached
  // only after a successful same-origin fetch, preserving the exact static asset.
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
    if (response.ok && response.type === 'basic') caches.open(VERSION).then(cache => cache.put(request, response.clone()));
    return response;
  })));
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

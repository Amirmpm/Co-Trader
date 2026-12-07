/* Static-only offline shell. No API interception, telemetry, or user-data caching. */
'use strict';
const VERSION = 'co-trader-shell-v1';
const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/icons/icon.svg',
  '/css/style.css', '/css/redesign.css', '/fonts/Vazirmatn-Regular.woff2',
  '/js/i18n.js', '/js/fa.js', '/js/data.js', '/js/agg.js', '/js/settings.js',
  '/js/journal.js', '/js/backtest-sessions.js', '/js/guardrails.js', '/js/coach.js',
  '/js/academy.js', '/js/drills.js', '/js/chart.js', '/js/tools.js', '/js/costs.js',
  '/js/trade.js', '/js/guess.js', '/js/mistakes.js', '/js/skills.js', '/js/prop.js',
  '/js/program.js', '/js/scenarios.js', '/js/ai.js', '/js/mentor.js', '/js/app.js', '/js/workspace.js'
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(async cache => {
    const results = await Promise.allSettled(SHELL.map(url => cache.add(new Request(url, {cache: 'reload'}))));
    // Never activate a partial shell: the prior worker/cache remains usable.
    if (results.some(result => result.status === 'rejected')) throw new Error('App shell could not be cached completely');
    await self.skipWaiting();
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
self.addEventListener('message', event => { if (event.data === 'SKIP_WAITING') self.skipWaiting(); });

// public/sw.js
//
// Phase 33R — service worker for push notifications.
// Phase 34G — extended with Workbox precache + runtime caching so the
// app shell loads on flaky / dead-zone connections (Gujarat field
// reality). Push handlers from 33R kept intact.
// Phase 35.0 pass 5 — version bump to force installed PWAs to drop the
// old bundle. Owner reported the Log meeting/lead position fix wasn't
// visible after `7ac8783` deployed — root cause: SW served the cached
// bundle. Touching this header changes the SW hash, which triggers
// `update found` on every client and a fresh precache rebuild on next
// navigation. SW_BUILD_TAG = '2026-05-16T18:00'
//
// Lives at /sw.js (root scope) so it can intercept push events
// for the whole app. Registered from src/utils/pushNotifications.js
// on rep login. With vite-plugin-pwa using strategies: 'injectManifest'
// + srcDir: 'public' + filename: 'sw.js', Workbox precache manifest
// is injected at build time via the precacheAndRoute call below.

import { precacheAndRoute, matchPrecache } from 'workbox-precaching'
import { registerRoute, NavigationRoute } from 'workbox-routing'
import { CacheFirst, StaleWhileRevalidate, NetworkFirst } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'
import { CacheableResponsePlugin } from 'workbox-cacheable-response'

// ─── PRECACHE ───────────────────────────────────────────────────────
// vite-plugin-pwa injects the build manifest here. Without it the
// app shell would not be cached offline.
// directoryIndex off: '/' must reach freshShellFirst below, not the saved index.html (blank page after a deploy).
precacheAndRoute(self.__WB_MANIFEST || [], { directoryIndex: null })

// SPA navigation fallback — any unknown route falls back to
// /index.html (the React Router root). Lets reps land on /work,
// /leads/<uuid>, /quotes etc. even when offline. The actual page
// data still needs Supabase, but the chrome at least renders.
//
// Phase 34Z.27 — denylist /assets/ + /fonts/ so dynamic JS chunks,
// font files, and other build artefacts aren't replaced with the
// index.html shell when the SW can't find them in precache. Without
// this, `import('html2canvas')` for the PDF renderer was loading
// HTML — Safari rejected it as "Expected a JavaScript-or-Wasm module
// script but the server responded with a MIME type of text/html."
// Phase 870 — page loads go to the network first (5 s cap), the saved
// copy only when offline / slow / server error. A saved index.html from
// an older deploy points at an entry file Vercel no longer serves (404)
// -> blank page until the new SW finished installing (seen 13 Dec 2026).
async function freshShellFirst({ request }) {
  try {
    const res = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
    ])
    if (res.ok || res.type === 'opaqueredirect') return res
  } catch { /* offline or slow: use the saved copy */ }
  return (await matchPrecache('/index.html')) || fetch(request)
}

registerRoute(new NavigationRoute(freshShellFirst, {
  denylist: [
    /^\/assets\//,
    /^\/fonts\//,
    /^\/letterheads\//,
    // Phase 181 — server endpoints must NOT get the SPA shell. /apk (the
    // APK download redirect → /api/apk) + every /api/* edge fn were being
    // served index.html → the in-app "Update" button landed on the login
    // page instead of downloading the APK. Mirrors vercel.json's catch-all
    // exclusion of api/.
    /^\/api\//,
    /^\/apk(?:[/?#]|$)/,
    // Bundled GSRTC pitch deck (public/deck/). The deck page AND its iframes
    // (dashboard-real.html / dashboard-map.html) are same-origin navigations —
    // without this they'd be served the SPA login shell instead of the deck.
    // Mirrors the /apk fix.
    /^\/deck(?:[/?#]|$)/,
    // Phase 223 — the quote-PDF share link /pdf/<ref>?t=<token> is a Vercel
    // function (api/pdf/[ref]) that 302-redirects to the signed PDF. Without
    // this, a rep's installed app (service worker registered) served the
    // /pdf/ navigation the SPA login shell — so the rep saw the LOGIN page
    // when opening their own shared quote link (clients, with no SW, were
    // unaffected + got the PDF). Mirrors the /api + /apk fix (Phase 181/76).
    /^\/pdf(?:[/?#]|$)/,
    // Phase 233 — the PUBLIC GSRTC-LED marketing landing (public/led/index.html)
    // is a real static file, not the SPA. A rep with the SW installed (or anyone
    // previewing) must get the landing, not the login shell. Prospects (no SW)
    // hit the static file directly. Mirrors the /deck + /pdf fix.
    /^\/led(?:[/?#]|$)/,
    // Phase 287 — the password-gated investor page (public/investor/index.html)
    // is a static file, not the SPA. Must serve the page, not the login shell.
    // Mirrors the /led + /deck fix.
    /^\/investor(?:[/?#]|$)/,
  ],
}))

// ─── RUNTIME CACHE — Google Fonts ────────────────────────────────────
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com'
            || url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'google-fonts',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  }),
)

// ─── RUNTIME CACHE — Leaflet map tiles ──────────────────────────────
// Phase 34Z.2 — `tile.openstreetmap.org` (canonical, no subdomain
// rotation) added alongside the legacy `a/b/c.tile.openstreetmap.org`
// hosts so the new MeetingsMapPanel URL pattern also hits the cache.
registerRoute(
  ({ url }) => url.host === 'tile.openstreetmap.org'
            || url.host.endsWith('.tile.openstreetmap.org')
            || url.host === 'api.maptiler.com'
            || url.host === 'a.basemaps.cartocdn.com'
            || url.host === 'b.basemaps.cartocdn.com'
            || url.host === 'c.basemaps.cartocdn.com',
  new CacheFirst({
    cacheName: 'map-tiles',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 30 }),
    ],
  }),
)

// ─── RUNTIME CACHE — Supabase GET reads (network-first) ─────────────
// Truth 6 (deep-audit root cause of "must reload to see new data"):
// StaleWhileRevalidate served EVERY /rest/v1/ read from cache first —
// the whole app was permanently one fetch behind. Every refresh path
// (polls, realtime, focus) fired correctly but rendered stale bytes;
// pages without a poll stayed old until a manual reload. NetworkFirst
// = live data always when online (4s timeout), cache ONLY as the
// offline fallback. Mutations still never cached.
registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    url.host.endsWith('.supabase.co') &&
    url.pathname.startsWith('/rest/v1/'),
  new NetworkFirst({
    cacheName: 'supabase-reads',
    networkTimeoutSeconds: 4,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 }),
    ],
  }),
)

// ─── RUNTIME CACHE — bundled offline pitch deck (in-app presentations) ──────
// Phase 181 — the GSRTC deck (/deck/*) is self-contained + large + immutable
// per release: the deck HTML, the console iframe, the media-report PDF, and the
// hero/station videos. CacheFirst = instant load + works with ZERO internet
// after the first online open (the field-meeting "Start Presentation" flow).
// Additive: matches only same-origin /deck/ GETs, touches no existing route
// and adds no latency to any rep hot path (§45). On a new deck release, bump
// the cacheName suffix so reps re-fetch.
registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    url.origin === self.location.origin &&
    url.pathname.startsWith('/deck/'),
  new CacheFirst({
    cacheName: 'pitch-deck-v21',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 90 }),
    ],
  }),
)

// ─── INSTALL / ACTIVATE ─────────────────────────────────────────────
self.addEventListener('install', (event) => {
  // Activate the new SW immediately on update — don't wait for tabs to close.
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  // Take over open pages on first install.
  event.waitUntil(Promise.all([self.clients.claim(), dropHtmlAssets()]))
})

// Phase 829: a precache fetch that ran mid-deploy got the SPA index.html (200) for a .js file and kept
// it forever (same hashed URL is never re-fetched), crashing that page. Drop such entries; workbox
// then loads them from the network and the next install stores the real file.
async function dropHtmlAssets() {
  try {
    for (const name of await caches.keys()) {
      if (!name.startsWith('workbox-precache')) continue
      const cache = await caches.open(name)
      for (const req of await cache.keys()) {
        if (!/\.(js|css)(\?|$)/.test(req.url)) continue
        const res = await cache.match(req)
        if ((res?.headers.get('content-type') || '').includes('text/html')) await cache.delete(req)
      }
    }
  } catch { /* never block activation */ }
}


// ─── PUSH (Phase 33R/W) ─────────────────────────────────────────────
self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch (e) {
    payload = { title: 'Untitled OS', body: event.data ? event.data.text() : '' }
  }

  const title = payload.title || 'Untitled OS'
  const options = {
    body: payload.body || '',
    icon: payload.icon || '/icon-192.png',
    badge: payload.badge || '/icon-192.png',
    tag:   payload.tag || 'untitled',
    data:  { url: payload.url || '/' },
    requireInteraction: !!payload.requireInteraction,
    // Phase 34Z.56 — Android-friendly defaults. Majority of the team
    // runs on Android tablets. iOS Safari silently ignores fields it
    // doesn't support, so these are safe for both platforms.
    //   vibrate    — short double-buzz; Android only.
    //   silent     — explicit false because some Samsung Internet
    //                versions default-mute push without it.
    //   renotify   — re-notify when the same tag fires twice; rep
    //                needs to see the second alert (e.g. two follow-
    //                ups due in a row).
    //   lang       — better TTS / accessibility on Android.
    vibrate: [120, 60, 120],
    silent: false,
    renotify: true,
    lang: 'en-IN',
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      // Focus an existing tab if open; otherwise open a new one.
      for (const client of list) {
        if (client.url.includes(self.registration.scope) && 'focus' in client) {
          client.navigate(url)
          return client.focus()
        }
      }
      return self.clients.openWindow(url)
    })
  )
})

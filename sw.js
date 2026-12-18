/**
 * BoardsBuddy Service Worker (PWA Shell)
 *
 * Security Rules:
 * - Never intercepts or caches non-GET requests.
 * - Never intercepts cross-origin calls (Supabase Auth/DB/Storage, Google OAuth, CDNs).
 * - Never caches /api/* endpoints, auth callbacks, private user data, or /admin/* pages.
 * - Uses Network-First on same-origin app shell so deployments apply immediately when online,
 *   while preserving offline app-shell startup when disconnected.
 */

const CACHE_NAME = 'boardsbuddy-shell-v1';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/favicon-32x32.png',
  '/apple-touch-icon.png',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/css/variables.css',
  '/css/base.css',
  '/css/layout.css',
  '/css/components.css',
  '/js/theme-init.js',
  '/js/config.js',
  '/js/utils/ui.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('boardsbuddy-shell-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function isCacheableStaticPath(pathname) {
  return (
    pathname.startsWith('/css/') ||
    pathname.startsWith('/js/') ||
    pathname.startsWith('/icons/') ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/favicon.ico' ||
    pathname === '/favicon-16x16.png' ||
    pathname === '/favicon-32x32.png' ||
    pathname === '/apple-touch-icon.png'
  );
}

function isSensitiveOrDynamicPath(url) {
  const p = url.pathname;
  if (p.startsWith('/api/') || p.startsWith('/admin')) return true;
  if (p.includes('auth')) return true;
  if (p.endsWith('.pdf') || p.endsWith('.mp4') || p.endsWith('.webm') || p.endsWith('.m3u8')) return true;
  if (url.searchParams.has('code') || url.searchParams.has('access_token') || url.searchParams.has('token')) {
    return true;
  }
  return false;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isSensitiveOrDynamicPath(url)) return;

  // Navigation requests: Network-first, falling back to cached home shell when offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.ok && resp.type === 'basic') {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match('/index.html')))
    );
    return;
  }

  // Same-origin UI static assets: Network-first with cache fallback
  if (isCacheableStaticPath(url.pathname)) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.ok && resp.type === 'basic') {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.match(req))
    );
  }
});

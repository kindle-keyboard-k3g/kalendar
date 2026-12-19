/**
 * @file sw.ts
 * @purpose Provide the Service Worker script for app-shell caching and read-only offline fallback.
 * @author k4 contributors
 * @date 2026-12-19
 * @version 0.1.0
 */

export const SERVICE_WORKER_JS = `const SHELL_CACHE = "k4-shell-v1";
const DATA_CACHE = "k4-data-v1";
const SHELL_URLS = [
  "/",
  "/manifest.webmanifest",
  "/assets/styles.css",
  "/assets/app.js",
  "/assets/fonts/Inter-400.ttf",
  "/assets/fonts/Inter-600.ttf",
  "/assets/fonts/Inter-700.ttf",
  "/assets/icons/app-icon.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(cache => cache.addAll(SHELL_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key !== SHELL_CACHE && key !== DATA_CACHE)
          .map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache auth or consent routes
  if (url.pathname.startsWith("/api/auth") || url.pathname === "/login" || url.pathname === "/consent") {
    return;
  }

  // Network-first with read-only cache fallback for /v1/admin/* GETs
  if (url.pathname.startsWith("/v1/admin/")) {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok && !url.pathname.endsWith("/preview.png")) {
            const copy = response.clone();
            caches.open(DATA_CACHE).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) {
            const headers = new Headers(cached.headers);
            headers.set("X-K4-Offline", "1");
            return new Response(cached.body, {
              status: cached.status,
              statusText: cached.statusText,
              headers
            });
          }
          return new Response(
            JSON.stringify({ error: "Sem conexão com o servidor k4.", offline: true }),
            { status: 503, headers: { "Content-Type": "application/json; charset=utf-8" } }
          );
        })
    );
    return;
  }

  // App shell assets: cache-first with background refresh
  if (url.pathname.startsWith("/assets/") || url.pathname === "/manifest.webmanifest") {
    event.respondWith(
      caches.match(request).then(cached => {
        const network = fetch(request).then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then(cache => cache.put(request, copy));
          }
          return response;
        });
        return cached || network;
      })
    );
    return;
  }

  // Main navigation shell "/"
  if (request.mode === "navigate" || url.pathname === "/") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then(cache => cache.put("/", copy));
          }
          return response;
        })
        .catch(async () => (await caches.match("/")) || new Response("Sem conexão.", { status: 503 }))
    );
  }
});
`;

/**
 * @file sw.ts
 * @purpose Provide the Service Worker script for app-shell caching and read-only offline fallback.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.1.0
 */

export const SERVICE_WORKER_JS = `const SHELL_CACHE = "kalendar-shell-v4";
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
          .filter(key => (key.startsWith("k4-") || key.startsWith("kalendar-")) && key !== SHELL_CACHE)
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

  // Family data is private to the authenticated page; never persist it in Cache Storage.
  if (url.pathname.startsWith("/v1/admin/")) {
    event.respondWith(
      fetch(request, { cache: "no-store" }).catch(() => new Response(
        JSON.stringify({ error: "Sem conexão com o servidor Kalendar.", offline: true }),
        { status: 503, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } }
      ))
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
        if (!cached) return network;
        network.catch(() => cached);
        return cached;
      })
    );
    return;
  }

  // Main navigation shell "/"
  if (url.pathname === "/") {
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

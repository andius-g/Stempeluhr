const CACHE_NAME = "stempeluhr-v2.2.3";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=223",
  "./jspdf.umd.min.js?v=421",
  "./scribbles.js?v=223",
  "./holidays-nds.js?v=223",
  "./phrases.js?v=223",
  "./pdf-export.js?v=223",
  "./keypad.js?v=223",
  "./time-engine.js?v=223",
  "./platform-bridge.js?v=223",
  "./app.js?v=223",
  "./manifest.json",
  "./manifest-rose.json",
  "./favicon_32.png",
  "./favicon_180.png",
  "./favicon_192.png",
  "./favicon_512.png",
  "./favicon_rose_32.png",
  "./favicon_rose_180.png",
  "./favicon_rose_192.png",
  "./favicon_rose_512.png"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow("./index.html");
    })
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;
  if (reqUrl.protocol !== "http:" && reqUrl.protocol !== "https:") return;
  if (reqUrl.searchParams.has("ping")) return;

  if (event.request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);
        try {
          const networkResponse = await fetch(event.request, { signal: controller.signal });
          clearTimeout(timeoutId);
          if (networkResponse && networkResponse.ok && networkResponse.type === "basic") {
            const copy = networkResponse.clone();
            const copyRoot = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put("./index.html", copy);
              cache.put("./", copyRoot);
            });
          }
          return networkResponse;
        } catch (err) {
          clearTimeout(timeoutId);
          const cached = (await caches.match("./index.html")) || (await caches.match("./"));
          return cached || Response.error();
        }
      })()
    );
    return;
  }

  event.respondWith(
    caches.match(event.request, { ignoreSearch: false }).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request, { ignoreSearch: true }).then((fb) => fb || Response.error()));
    })
  );
});
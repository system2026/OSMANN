
const CACHE_NAME = "osman-offline-v4";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2",
  "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"
];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(
      CORE_ASSETS.map(url =>
        cache.add(new Request(url, { mode: "no-cors" }))
      )
    );
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();

    await Promise.all(
      keys
        .filter(key =>
          key.startsWith("osman-offline-") &&
          key !== CACHE_NAME
        )
        .map(key => caches.delete(key))
    );

    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request;

  if (req.method !== "GET") return;

  const url = new URL(req.url);
  const isAppAsset = url.origin === self.location.origin;
  const isLibrary = url.hostname === "cdn.jsdelivr.net";

  if (!isAppAsset && !isLibrary) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    const cached = await cache.match(req, {
      ignoreSearch: isLibrary
    });

    if (cached) {
      if (isAppAsset) return cached;

      event.waitUntil(
        fetch(req)
          .then(res => {
            if (res && (res.ok || res.type === "opaque")) {
              return cache.put(req, res.clone());
            }
          })
          .catch(() => {})
      );

      return cached;
    }

    try {
      const res = await fetch(req);

      if (res && (res.ok || res.type === "opaque")) {
        await cache.put(req, res.clone());
      }

      return res;

    } catch (err) {
      if (isAppAsset) {
        const fallback = await cache.match("./index.html");
        if (fallback) return fallback;
      }

      return new Response(
        "أنت غير متصل بالإنترنت، ولم تُخزّن هذه المكتبة بعد. افتح التطبيق مرة واحدة مع الإنترنت ثم أعد المحاولة.",
        {
          status: 503,
          headers: {
            "Content-Type": "text/plain; charset=utf-8"
          }
        }
      );
    }
  })());
});

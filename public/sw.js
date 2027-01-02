// Opens the app without signal, from the copy lib/offline.ts keeps. Nothing under /api/ is kept.
const CACHE = "housemate-app";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (request.mode === "navigate" && url.pathname === "/") {
    event.respondWith(page(request));
  } else if (/^\/(_next\/static|example)\//.test(url.pathname)) {
    event.respondWith(
      caches.match(request, { cacheName: CACHE, ignoreVary: true }).then((kept) => kept || fetch(request))
    );
  }
});

/** The live page if it comes, otherwise the kept one. */
async function page(request) {
  const kept = await caches.match("/", { cacheName: CACHE, ignoreVary: true });
  const live = fetch(request).then(async (response) => {
    // Signed out or no longer approved: the kept copy goes.
    if (response.status === 401) await caches.delete(CACHE);
    else if (response.status >= 500 && kept) return kept;
    return response;
  });
  if (!kept) return live;
  // One bar of signal shouldn't leave someone waiting to find the stopcock.
  const slow = new Promise((resolve) => setTimeout(resolve, 5000, kept));
  return Promise.race([live, slow]).catch(() => kept);
}

// The app used to keep an offline copy of itself. This removes that copy and then itself.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(caches.delete("housemate-app").then(() => self.registration.unregister()))
);

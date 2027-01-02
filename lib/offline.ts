/**
 * Keep the app itself on the phone, so a signed-in home opens without signal.
 * public/sw.js serves these copies; signing out removes them.
 */
export const APP_CACHE = "housemate-app";

export async function keepForOffline() {
  if (!("serviceWorker" in navigator) || !window.caches) return;
  await navigator.serviceWorker.register("/sw.js");
  const loaded = [
    ...[...document.querySelectorAll<HTMLScriptElement>("script[src]")].map((e) => e.src),
    ...[...document.querySelectorAll<HTMLLinkElement>("link[href]")].map((e) => e.href),
    ...performance.getEntriesByType("resource").map((e) => e.name),
  ].filter((url) => /^\/(_next\/static|example)\//.test(new URL(url).pathname));
  // The page last: once it is kept, everything it needs is too.
  const wanted = new Set([...loaded, new URL("/", location.href).href]);

  const cache = await caches.open(APP_CACHE);
  for (const request of await cache.keys()) if (!wanted.has(request.url)) await cache.delete(request);
  for (const url of wanted) {
    // The built files never change; the page itself is replaced every time.
    if (new URL(url).pathname !== "/" && (await cache.match(url, { ignoreVary: true }))) continue;
    await cache.add(url).catch(() => {});
  }
}

export const forgetOffline = () => {
  window.caches?.delete(APP_CACHE).catch(() => {});
};

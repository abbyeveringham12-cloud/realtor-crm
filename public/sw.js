/*
 * CRM service worker. Keeps it simple and private:
 * - Pages and API calls always come from the network (never stored), so nobody sees old or someone
 *   else's data. If there's no signal, pages show the offline screen instead.
 * - Next.js build files (/_next/static, their names change with every deploy), icons and fonts are
 *   stored after first use so the app opens fast.
 */
const VERSION = "v1";
const STATIC = `crm-static-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("crm-") && k !== STATIC).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isStaticAsset = (url) =>
  (url.origin === self.location.origin &&
    (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname === "/yeti.png")) ||
  url.origin === "https://fonts.gstatic.com" ||
  url.origin === "https://fonts.googleapis.com";

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Pages: straight from the network; the offline screen only when the network fails.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // Build files, icons and fonts: from storage if we have them, otherwise fetch and keep a copy.
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok || res.type === "opaque") cache.put(req, res.clone());
        return res;
      }),
    );
  }
  // Everything else (API calls, data, photos, server actions): untouched, straight to the network.
});

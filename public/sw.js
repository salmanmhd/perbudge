/* Perbudge service worker: makes the app installable, and shows the offline
   screen when the server can't be reached. It never caches personal data:
   pages and API calls always go to the network. */
const CACHE = "perbudge-offline-v1";
const OFFLINE_URL = "/offline.html";
/** A connection that hangs this long is as good as none. */
const TIMEOUT_MS = 12000;

self.addEventListener("install", (event) => {
  // Saved now, because it is needed exactly when it can't be fetched.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" })))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function page(request) {
  const offline = () => caches.match(OFFLINE_URL);
  let timer;
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
      }),
    ]);
    // The server, or what stands in front of it, is down.
    if ([502, 503, 504].includes(response.status)) return (await offline()) ?? response;
    return response;
  } catch (error) {
    const cached = await offline();
    if (cached) return cached;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.mode !== "navigate") return;
  event.respondWith(page(req));
});

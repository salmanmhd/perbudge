/* Perbudge service worker: makes the app installable and shows a friendly
   page when offline. It never caches personal data: pages and API calls always
   go to the network. */
const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Perbudge</title>
<style>body{font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#fff;color:#111;text-align:center;padding:24px}
@media(prefers-color-scheme:dark){body{background:#0a0a0a;color:#eee}}
.t{width:64px;height:64px;border-radius:16px;display:block;margin:0 auto 16px}
button{margin-top:16px;padding:10px 18px;border-radius:999px;border:0;background:#1F6B60;color:#fff;font-weight:600;font-size:15px}</style></head>
<body><div><svg class="t" viewBox="0 0 48 48"><rect width="48" height="48" rx="13" fill="#1F6B60"/><rect x="13" y="11" width="8.5" height="26" rx="4.25" fill="#fff"/><path d="M24 11H25A10.5 10.5 0 0 1 25 32H24Z" fill="#8FE3C8"/></svg><h1 style="font-size:20px;margin:0 0 6px">You're offline</h1>
<p style="opacity:.7;margin:0">Perbudge needs a connection to load your data.</p>
<button onclick="location.reload()">Try again</button></div></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.mode !== "navigate") return;
  event.respondWith(
    fetch(req).catch(
      () => new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } })
    )
  );
});

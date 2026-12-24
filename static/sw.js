const V = "faded-v23";
const SHELL = ["/", "/static/style.css?v=23", "/static/motion.js?v=23", "/static/app.js?v=23", "/static/manifest.json", "/static/logo-gold.webp", "/static/emblem.webp", "/static/icon-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match("/"))));
});
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || "Raj Faded Studio", { body: d.body || "", tag: d.tag, icon: "/static/icon-192.png", badge: "/static/icon-192.png", vibrate: [200, 100, 200] }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window" }).then(cs => cs[0] ? cs[0].focus() : clients.openWindow("/")));
});

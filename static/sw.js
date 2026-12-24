const V = "faded-v25";
const SHELL = ["/", "/static/style.css?v=25", "/static/motion.js?v=25", "/static/app.js?v=25", "/static/manifest.json", "/static/logo-gold.webp", "/static/emblem.webp", "/static/icon-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  const keep = r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; };
  if (u.searchParams.has("v")) return e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(keep)));  // never changes
  const net = fetch(e.request, { cache: "no-cache" }).then(keep);
  e.waitUntil(net.catch(() => {}));
  if (u.pathname.startsWith("/static/")) return e.respondWith(caches.match(e.request).then(r => r || net));  // pictures: saved copy now, refreshed behind
  e.respondWith(new Promise((ok, no) => {  // the network gets 2.5 seconds, then the saved copy opens the app
    const saved = () => caches.match(e.request).then(r => r || (e.request.mode === "navigate" ? caches.match("/") : undefined));
    const t = setTimeout(() => saved().then(r => r && ok(r)), 2500);
    net.then(r => { clearTimeout(t); ok(r); }, () => { clearTimeout(t); saved().then(r => r ? ok(r) : no()); });
  }));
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

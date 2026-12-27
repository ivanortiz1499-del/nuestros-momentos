// Guarda la app completa para usarla sin internet. Al publicar cambios, sube VERSION.
const VERSION = "momentos-2";
const ARCHIVOS = ["./", "app.css", "app.js", "laminas.json", "manifest.webmanifest",
  "fonts/poppins-latin-400-normal.woff2", "fonts/poppins-latin-600-normal.woff2", "icons/icon-192.png", "icons/icon-512.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(VERSION)
  .then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith("momentos-") && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async c =>
    await c.match(e.request.mode === "navigate" ? "./" : e.request, { ignoreSearch: true }) || fetch(e.request)));
});

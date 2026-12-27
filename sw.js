// Guarda la app completa para usarla sin internet. Al publicar cambios, sube VERSION.
const VERSION = "momentos-3";
const ARCHIVOS = ["./", "app.css", "app.js", "laminas.json", "manifest.webmanifest",
  "fonts/poppins-latin-400-normal.woff2", "fonts/poppins-latin-600-normal.woff2", "icons/icon-192.png", "icons/icon-512.png"];
const llenar = () => caches.open(VERSION).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: "reload" }))));
self.addEventListener("install", e => e.waitUntil(llenar().then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith("momentos-") && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  const abre = e.request.mode === "navigate";
  const guardado = caches.open(VERSION).then(c => c.match(abre ? "./" : e.request, { ignoreSearch: true }));
  // Otra app del mismo dominio puede borrar esta copia: si falta al abrir, se vuelve a descargar completa
  if (abre) e.waitUntil(guardado.then(g => g || llenar()).catch(() => {}));
  e.respondWith(guardado.then(g => g || fetch(e.request)));
});

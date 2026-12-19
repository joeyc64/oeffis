// Offline-Speicher der App.
// App-Dateien: zuerst aus dem Netz (damit Aenderungen sofort bei allen ankommen),
// ohne Netz aus dem Speicher. Fahrplan: sofort aus dem Speicher, im Hintergrund aktualisieren.
// Wichtig: am Browser-Zwischenspeicher vorbei fragen (cache: "no-cache"), denn GitHub Pages erlaubt
// 10 Min. Zwischenspeichern - sonst kommen nach einem Update noch alte (oder gemischte) Dateien.
const CACHE = "oeffis-v2";
const SHELL = ["./", "index.html", "style.css", "version.js", "config.js", "router.js", "app.js",
               "manifest.webmanifest", "icons/apple-touch-icon.png", "icons/icon-192.png", "data/timetable.json"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function networkFirst(req) {
  const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
  // Seitenaufrufe (mode "navigate") lassen sich nicht mit Optionen neu verpacken -> ueber die Adresse holen
  const net = fetch(req.mode === "navigate" ? req.url : req, { cache: "no-cache" }).then((res) => {
    if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
    return res;
  });
  return Promise.race([net, timeout.then(() => caches.match(req))])
    .then((res) => res || net)
    .catch(() => caches.match(req).then((r) => r || caches.match("index.html")));
}

function staleWhileRevalidate(req) {
  return caches.open(CACHE).then((c) => c.match(req).then((cached) => {
    const net = fetch(req, { cache: "no-cache" }).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => cached);
    return cached || net;
  }));
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // Ortssuche, Karten: direkt ins Netz
  if (url.pathname.endsWith("/data/timetable.json")) e.respondWith(staleWhileRevalidate(e.request));
  else e.respondWith(networkFirst(e.request));
});

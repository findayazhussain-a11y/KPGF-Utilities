// Offline support: keeps the app files on the phone so it opens with no signal.
// Change VERSION whenever you upload new files, so phones pick up the update.
const VERSION = "kpgf-utilities-v5";
const FILES = ["./", "index.html", "checklists.js", "mtbf.js", "mtcore.js", "firebase-config.js", "jspdf.umd.min.js", "jspdf.plugin.autotable.min.js", "exceljs.min.js", "logo.png", "manifest.json", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];
const SDK = "https://www.gstatic.com/firebasejs/";

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});

// Only the app's own files and the Firebase library are cached.
// Sign-in and database traffic always go straight to Google.
self.addEventListener("fetch", e => {
  const url = e.request.url;
  if (e.request.method !== "GET") return;
  if (!url.startsWith(self.location.origin) && !url.startsWith(SDK)) return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("index.html")))
  );
});

/* Network-first service worker: always tries the network so updates reach her,
   falls back to the last copy when offline. Firebase traffic is never touched. */
const CACHE = "b2b-v27";
/* Everything the app needs to open without a connection, saved right at the start.
   A new file in assets/js goes in this list too. */
const MODULES = `
  config daily dailysave device door fb firebase-config firstnight herlines names news picture player playlist picks push recordings seals
  sky songs state suggestions tags teaser theme time ui views/admin views/dailysongs views/home views/how
  views/launch views/letters views/meanwhile views/recordings views/records views/someday`;
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./assets/icons/icon-192.png",
  "./assets/css/app.css?v=27",
  "./assets/js/main.js?v=27",
  ...MODULES.trim().split(/\s+/).map((m) => `./assets/js/${m}.js`),
  ...["app", "auth", "firestore"].map((m) => `https://www.gstatic.com/firebasejs/13.5.1/firebase-${m}.js`),
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: "no-cache" })).catch(() => {}))))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/* A push is always empty: the sentence lives here, so nothing private travels.
   Every push must show something, or iOS cuts the phone off. */
self.addEventListener("push", (e) => {
  e.waitUntil(self.registration.showNotification("Something's in the mailbox", { tag: "mailbox", renotify: true, icon: "./assets/icons/icon-192.png" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((all) => {
      const open = all.find((c) => c.url.startsWith(self.registration.scope));
      return open ? open.focus() : self.clients.openWindow("./#/home");
    }),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const fonts = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  const sdk = url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/");
  if (!sameOrigin && !fonts && !sdk) return;
  // Same-origin files revalidate with the server every time (GitHub Pages caches for 10 min).
  const live = sameOrigin ? fetch(req.url, { cache: "no-cache", credentials: "same-origin" }) : fetch(req);
  e.respondWith(
    live
      .then((res) => {
        if (res && (res.ok || res.type === "opaque")) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("./index.html") : undefined))),
  );
});

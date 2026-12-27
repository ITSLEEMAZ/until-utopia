/* Service worker: updates reach her when there's a connection, and the site opens without one.
   What's saved is always one whole version. Its files are fetched together when this worker is
   installed and never replaced afterwards, so two versions can't meet in one page. Firebase traffic
   is never touched. */
const V = "35";
const CACHE = "b2b-v" + V;
const FONTS = "b2b-fonts";
const PATIENCE = 3500; // a connection that's slower than this gets the saved copy
/* Everything the site needs to open without a connection. A new file in assets/js goes in this list too. */
const MODULES = `
  config copy daily dailysave device door drafts fb find firebase-config firstnight herlines lines names news opened pages picture player playlist picks push recordings seals shelf
  shapes sidea sky songs starsky ink state suggestions tags teaser theme time ui underline whys views/admin views/ahead views/dailysongs views/doornote views/home views/how
  views/launch views/letters views/linelist views/meanwhile views/oursongs views/ready views/recordings views/records views/sections views/shapes views/someday`;
const PAGES = ["./index.html", "./side-b/index.html", "./archive/2025/index.html"]; // each says its version in a meta tag
const full = (u) => new URL(u, self.registration.scope).href;
const SHELL = [
  ...PAGES,
  "./manifest.webmanifest",
  "./assets/icons/icon-192.png",
  `./assets/css/app.css?v=${V}`,
  `./assets/js/main.js?v=${V}`,
  ...MODULES.trim().split(/\s+/).map((m) => `./assets/js/${m}.js`),
  `./side-b/style.css?v=${V}`,
  `./side-b/app.js?v=${V}`,
  `./side-b/load.js?v=${V}`,
  "./side-b/unwrap.js",
  `./archive/2025/load.js?v=${V}`,
  "./assets/vendor/confetti-1.6.0.js",
  "./assets/vendor/confetti-1.9.3.js",
].map(full);
/* Side A's page may still be last year's, or not there at all: then it needs a connection, and the rest is saved without it. */
const SIDE_A = ["./archive/2025/index.html", `./archive/2025/load.js?v=${V}`].map(full);
const SDK = ["app", "auth", "firestore"].map((m) => `https://www.gstatic.com/firebasejs/13.5.1/firebase-${m}.js`);
const versionOf = (html) => (html.match(/<meta name="version" content="(\w+)"/) || [])[1];

async function saveAll() {
  const got = new Map(
    await Promise.all(
      [...SHELL, ...SDK].map(async (u) => {
        const res = await fetch(new Request(u, SDK.includes(u) ? {} : { cache: "reload" }));
        if (res.status === 404 && SIDE_A.includes(u)) return [u, null];
        if (!res.ok) throw new Error(`${res.status} ${u}`);
        return [u, res];
      }),
    ),
  );
  const version = new Map();
  for (const p of PAGES.map(full)) version.set(p, got.get(p) && versionOf(await got.get(p).clone().text()));
  // Last year's page says no version. Any other version means the site is just being updated.
  if (!version.get(SIDE_A[0])) for (const u of SIDE_A) version.delete(u), got.delete(u);
  else if (!got.get(SIDE_A[1])) throw new Error("not all there yet: " + SIDE_A[1]);
  for (const [p, v] of version) if (v !== V) throw new Error("another version: " + p);
  const c = await caches.open(CACHE);
  await Promise.all([...got].map(async ([u, res]) => c.put(u, SDK.includes(u) ? res : answer({ res, body: await res.arrayBuffer() }))));
}

self.addEventListener("install", (e) => {
  // All of it or nothing: otherwise the worker before this one stays, and the browser tries again later.
  e.waitUntil(
    saveAll()
      .catch((err) => caches.delete(CACHE).then(() => Promise.reject(err)))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== FONTS).map((k) => caches.delete(k))))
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

/* Where each open page takes its files from: "live" (the same version as saved, so either will do),
   "saved" (the connection didn't answer), or "other" (another version: nothing saved may be mixed in). */
const modes = new Map();
let lastMode = "live"; // for browsers that don't say which page a file is for

/** The whole answer, or an error once patience runs out. */
async function whole(url, init) {
  const stop = new AbortController();
  const t = setTimeout(() => stop.abort(), PATIENCE);
  try {
    const res = await fetch(url, { cache: "no-cache", credentials: "same-origin", signal: stop.signal, ...init });
    return { res, body: res.type === "opaqueredirect" ? null : await res.arrayBuffer() };
  } finally {
    clearTimeout(t);
  }
}
/* Not to be kept by the page: the browser's own memory would hand yesterday's files to today's version. */
const answer = ({ res, body }) =>
  new Response(body, { status: res.status, statusText: res.statusText, headers: { "content-type": res.headers.get("content-type") || "", "cache-control": "no-store" } });

async function page(e, url) {
  const as = (mode) => {
    lastMode = mode;
    if (e.resultingClientId) modes.set(e.resultingClientId, mode);
    if (modes.size > 30) modes.delete(modes.keys().next().value);
  };
  let got;
  try {
    got = await whole(e.request.url, { redirect: "manual" });
    if (got.res.status >= 500) throw new Error(got.res.status);
  } catch {
    const saved = await caches.match(url, { cacheName: CACHE });
    as(saved ? "saved" : "other");
    return saved || fetch(e.request);
  }
  if (!got.body) return got.res; // sent on to another address
  as(versionOf(new TextDecoder().decode(got.body)) === V ? "live" : "other");
  return answer(got);
}

async function file(e, url) {
  const known = modes.get(e.clientId);
  const mode = known || lastMode;
  if (mode === "other") {
    const res = await fetch(url, { cache: "no-cache", credentials: "same-origin" });
    return answer({ res, body: res.body });
  }
  if (mode === "live") {
    try {
      const got = await whole(url);
      if (got.res.ok) return answer(got);
    } catch {
      // One that doesn't come is enough: the rest of this page doesn't wait for the connection again.
      if (known) modes.set(e.clientId, "saved");
      else lastMode = "saved";
    }
  }
  return (await caches.match(url, { cacheName: CACHE })) || fetch(url);
}

async function font(req) {
  const c = await caches.open(FONTS);
  const hit = await c.match(req);
  const live = fetch(req).then((res) => {
    if (res.ok || res.type === "opaque") c.put(req, res.clone()).catch(() => {});
    return res;
  });
  if (!hit) return live;
  live.catch(() => {});
  return hit;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = req.url.split("#")[0];
  const { hostname, pathname, origin } = new URL(url);
  if (hostname === "fonts.googleapis.com" || hostname === "fonts.gstatic.com") return e.respondWith(font(req));
  if (SDK.includes(url)) return e.respondWith(caches.match(url, { cacheName: CACHE }).then((hit) => hit || fetch(req)));
  if (origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    const saved = origin + pathname + (pathname.endsWith("/") ? "index.html" : "");
    if (SHELL.includes(saved)) e.respondWith(page(e, saved));
  } else if (SHELL.includes(url)) e.respondWith(file(e, url));
});

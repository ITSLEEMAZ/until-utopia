/* Notifications. The bell (a small Worker) only learns that something exists and
   when it opens, never what it says. If it is down, the mailbox works as usual. */
import { PUSH } from "./config.js";
import { auth } from "./fb.js";
import { S, onChange, launchAt, birthdayAt, toDate } from "./state.js";
import { $, $$, esc, openSheet, store, toast } from "./ui.js";
import { canInstall } from "./device.js";

export const KINDS = [
  ["letters", "New letters", "right away"],
  ["sealed", "Sealed letters", "the morning they can be opened"],
  ["meanwhile", "Meanwhile pages", "the morning of the 1st"],
  ["records", "Big days", "when a record opens"],
];
const DEFAULTS = { on: true, letters: true, sealed: true, meanwhile: true, records: true, updated: 0 };

export const pushReady = () => !!(PUSH.url && PUSH.key);
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const uid = () => S.user && S.user.uid;
const prefs = () => ({ ...DEFAULTS, ...store.get("push-prefs:" + uid(), {}) });
const connected = () => store.get("push-on", "") === uid() && supported() && Notification.permission === "granted";

/** Show the invitation? Only where it can work and hasn't been answered. */
export const canAsk = () => pushReady() && supported() && !canInstall() && Notification.permission !== "denied" && !connected();

async function call(path, body) {
  const token = await auth.currentUser.getIdToken();
  const r = await fetch(PUSH.url.replace(/\/$/, "") + "/" + path, {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined, // no answer counts as unreachable
  });
  if (!r.ok) throw Object.assign(new Error("bell " + r.status), { status: r.status });
  return r.json();
}

/* ---------------- telling the bell, now or as soon as it answers ---------------- */

let flushing = false;
async function flush() {
  if (flushing || !pushReady() || !auth.currentUser) return;
  flushing = true;
  const me = uid();
  const key = "bell-outbox:" + me;
  try {
    let next;
    while (uid() === me && (next = store.get(key, [])[0])) {
      try {
        await call(next.path, next.body);
      } catch (e) {
        // Refused for good: drop it. Otherwise keep it for the next time.
        if (!(e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status))) break;
      }
      store.set(key, store.get(key, []).slice(1));
    }
  } finally {
    flushing = false;
  }
}
function tell(path, body) {
  if (!pushReady() || !uid()) return;
  const key = "bell-outbox:" + uid();
  store.set(key, [...store.get(key, []), { path, body }].slice(-60));
  flush();
}

export function letterSent(id, opensAt) {
  if (opensAt) markTold(id);
  tell("ring", { kind: "letter", id, at: opensAt ? opensAt.getTime() : null });
}
/** Taken back, or already opened: no ping needed any more. */
export const letterDone = (id) => tell("cancel", { id });

const pageId = (month, who) => `mw-${month}-${who}`;
export function pageSaved(month, text, reveal) {
  const id = pageId(month, uid());
  const written = !!text.trim();
  if (store.get("bell-page", "") === id + written) return;
  store.set("bell-page", id + written);
  tell(written ? "ring" : "cancel", written ? { kind: "meanwhile", id, at: reveal.getTime() } : { id });
}
export const pagesSeen = (month) => {
  const id = pageId(month, S.p.otherUid);
  if (store.get("bell-seen", "") === id) return;
  store.set("bell-seen", id);
  tell("cancel", { id });
};

const toldKey = () => "bell-told:" + uid();
const markTold = (id) => store.set(toldKey(), [...new Set([...store.get(toldKey(), []), id])].slice(-300));

/** For Maz: is the bell online, and does this device ring? Only a working bell takes the dates, and telling
    it the same ones again changes nothing. `dates`: as the server has them now, never this phone's saved copy,
    which could put old ones back. Throws when it doesn't answer. */
export async function bellState(dates) {
  if (!pushReady()) return { set: false, here: false };
  await call("dates", dates);
  return { set: true, here: connected() };
}

/** Sealed letters from before the bell existed, and Maz's dates. */
function catchUp() {
  if (!pushReady() || !S.user || !navigator.onLine) return;
  const told = store.get(toldKey(), []);
  for (const l of S.letters) {
    const o = toDate(l.opensAt);
    if (l.from === uid() && l.condition === "date" && !l.openedAt && o && o > new Date() && !told.includes(l.id)) letterSent(l.id, o);
  }
  if (S.p.isMaz && S.settings) {
    const b = birthdayAt();
    const dates = { launchAt: launchAt().getTime(), birthdayAt: b ? b.getTime() : null, unlocked: S.settings.birthdayUnlocked === true };
    const sign = JSON.stringify(dates);
    if (store.get("bell-dates", "") !== sign) {
      store.set("bell-dates", sign);
      tell("dates", dates);
    }
  }
}
onChange((w) => (w === "letters" || w === "settings") && catchUp());
addEventListener("online", flush);

/* ---------------- this phone ---------------- */

const keyBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function connect() {
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUSH.key) }));
  const r = await call("subscribe", { endpoint: sub.endpoint });
  store.set("push-on", uid());
  takePrefs(r.prefs);
}
const takePrefs = (p) => p && p.updated >= prefs().updated && store.set("push-prefs:" + uid(), p);

/* "Send me a test": rings only this phone, whatever the switches say. */
const TEST_GAP = 6e4;
const testWait = () => {
  const left = store.get("push-test", 0) + TEST_GAP - Date.now();
  return left > 0 && left <= TEST_GAP ? left : 0;
};
async function sendTest() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) {
    await connect();
    throw Object.assign(new Error("not saved yet"), { status: 404 });
  }
  try {
    takePrefs((await call("test", { endpoint: sub.endpoint })).prefs);
    store.set("push-test", Date.now());
  } catch (e) {
    if (e.status === 404) connect().catch(() => {}); // so that trying again works
    if (e.status === 429) store.set("push-test", Date.now());
    throw e;
  }
}
/** What the test doesn't show: the big ping stays away while its switch is off. */
function testSent() {
  const p = prefs();
  if (!p.on) return "Sent. But all notifications are off, so nothing else will ring.";
  if (S.p.isNena && !p.records) return `Sent. But Big days is off, so it won't ring ${Date.now() < launchAt() ? "at midnight when it opens" : "when a record opens"}.`;
  return "Sent. It should be here in a few seconds.";
}

/** On every open: phones sometimes swap their push address on their own. */
export async function checkPush() {
  if (!pushReady() || !S.user) return;
  flush();
  if (connected()) connect().catch((e) => console.warn("push", e));
}

/** This phone stops ringing for whoever is signing out: always, also without a connection. */
export async function disconnect() {
  if (!supported()) return;
  const known = pushReady() && connected();
  store.set("push-on", "");
  const moment = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const reg = await Promise.race([navigator.serviceWorker.ready, moment(2500)]);
    const sub = reg && (await reg.pushManager.getSubscription());
    if (!sub) return;
    // Both at once: the phone lets go even when the bell can't be told.
    const told = known ? call("unsubscribe", { endpoint: sub.endpoint }) : null;
    await Promise.race([Promise.allSettled([sub.unsubscribe(), told]), moment(2500)]);
  } catch (e) {
    console.warn("push", e);
  }
}

/* ---------------- the sheet ---------------- */

export function notificationsSheet(onDone) {
  const sheet = openSheet(`<h3 class="sheet-title">Notifications</h3><div id="nt"></div>`, { label: "Notifications", onClose: onDone });
  const box = $("#nt", sheet.el);
  let busy = false;

  const paint = () => {
    if (!supported()) return (box.innerHTML = `<p class="muted">This browser can't show them. They work from the icon on your Home Screen.</p>`);
    if (Notification.permission === "denied")
      return (box.innerHTML = `<p class="muted">They're turned off for this app on your phone. On iPhone, open <b>Settings</b>, then <b>Notifications</b>, choose <b>Until Utopia</b>, and allow them.</p>`);
    if (!connected()) {
      box.innerHTML = `
        <p class="muted">Your phone will only ever say “Something's in the mailbox”. Never who, never what.</p>
        <button class="btn btn-primary btn-block" id="nt-ask">Let me know when something arrives</button>
        <p class="form-msg" id="nt-msg" role="alert"></p>`;
      $("#nt-ask", box).onclick = turnOn;
      return;
    }
    const p = prefs();
    const row = (k, label, note, on, off) =>
      `<button class="toggle-row${k === "on" ? " toggle-all" : ""}" role="switch" aria-checked="${on}" data-k="${k}"${off ? " disabled" : ""}><span><b>${esc(label)}</b><small>${esc(note)}</small></span><i class="toggle" aria-hidden="true"></i></button>`;
    box.innerHTML =
      row("on", "All notifications", p.on ? "on" : "all off, your choices are kept", p.on) +
      KINDS.map(([k, label, note]) => row(k, label, note, p[k], !p.on)).join("") +
      `<p class="muted small">Your phone only ever says “Something's in the mailbox”.</p>
      <button class="btn btn-quiet btn-block" id="nt-test">Send me a test</button>
      <p class="form-msg nt-note" id="nt-note" role="status">${esc(note)}</p>`;
    $$("[data-k]", box).forEach((b) => (b.onclick = () => flip(b.dataset.k)));
    $("#nt-test", box).onclick = test;
    rest();
  };

  // One a minute, so the button rests after each.
  let note = "";
  let resting;
  let testing = false;
  const rest = () => {
    clearTimeout(resting);
    const b = $("#nt-test", box);
    if (!b || !b.isConnected) return;
    const wait = testWait();
    b.disabled = testing || wait > 0;
    if (wait) resting = setTimeout(rest, wait + 50);
  };
  const say = (text) => {
    note = text;
    const n = $("#nt-note", box);
    if (n) n.textContent = text;
  };
  const test = async () => {
    if (testing || testWait()) return;
    testing = true;
    rest();
    say("Sending…");
    try {
      await sendTest();
      say(testSent());
    } catch (e) {
      console.warn("push", e);
      say(e.status === 404 ? "This phone isn't connected yet. Try again in a minute." : e.status === 429 ? "One a minute. Wait a little, then try again." : "That didn't work. Check your connection and try again.");
    }
    testing = false;
    rest();
  };

  const flip = async (k) => {
    if (busy) return;
    busy = true;
    const was = prefs();
    const next = { ...was, [k]: !was[k] };
    // Switching everything on with nothing chosen would do nothing: choose all.
    if (k === "on" && next.on && !KINDS.some(([x]) => next[x])) KINDS.forEach(([x]) => (next[x] = true));
    store.set("push-prefs:" + uid(), next);
    paint();
    $(`[data-k="${k}"]`, box).focus({ preventScroll: true });
    try {
      const r = await call("prefs", next);
      store.set("push-prefs:" + uid(), r.prefs);
    } catch {
      store.set("push-prefs:" + uid(), was);
      paint();
      toast("That didn't save. Try again.");
    }
    busy = false;
  };

  // iPhone only asks if this runs straight from the tap.
  const turnOn = async () => {
    const btn = $("#nt-ask", box);
    btn.disabled = true;
    try {
      const answer = await Notification.requestPermission();
      if (answer !== "granted") return paint();
      await connect();
      if (!prefs().on) await flip("on");
      paint();
      toast("You'll know when something arrives");
    } catch (e) {
      console.warn("push", e);
      btn.disabled = false;
      const m = $("#nt-msg", box);
      if (m) m.textContent = "That didn't work. Check your connection and try again.";
    }
  };
  paint();
}

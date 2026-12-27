/* Until Utopia — Side C. Boot, sign-in, launch lock, routing. */
import {
  auth,
  db,
  configured,
  EMU,
  people,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  doc,
  collection,
  getDoc,
  setDoc,
  serverTimestamp,
  waitForPendingWrites,
  ready,
  forgetSaved,
} from "./fb.js";
import { toEmail, NAMES, RECORDINGS } from "./config.js";
import { S, emit, onChange, watchAll, alsoStop, watchSettings, saveProfile, stopAll, launchAt, savedLaunch, launchSure, doubtLaunch, markPresence, checkDay, loadDaily, serverNow, clockSure } from "./state.js";
import { $, $$, esc, toast, openSheet, closeAllSheets, store, ask, forgetPrivate } from "./ui.js";
import { initTheme, setThemePref, themePref, SIZES, textPref, setTextPref } from "./theme.js";
import { initPlayer, play, remark, close as closePlayer } from "./player.js";
import { forgetRecordings, stopUploads } from "./recordings.js";
import { showQueue, forgetDrafts } from "./songs.js";
import { unsent, adoptOldDraft } from "./drafts.js";
import { sendPage } from "./pages.js";
import { mountCountdown, mountOpening, mountInstall, installSheet } from "./views/launch.js";
import { watchWhys } from "./whys.js";
import { suggestSheet, watchSuggestions, newSuggestion } from "./suggestions.js";
import { checkShelf } from "./shelf.js";
import { copySheet } from "./copy.js";
import { closeNight } from "./views/shapes.js";
import { forgetOpened } from "./opened.js";
import { mountHow, howSheet } from "./views/how.js";
import { canInstall, isIOS, standalone } from "./device.js";
import { askClock } from "./door.js";
import { pushReady, checkPush, notificationsSheet, disconnect } from "./push.js";
import { startVisit, endVisit } from "./news.js";
import { cleanName, plainName, avatarOf, MAX_NAME } from "./names.js";
import { mountPicture, AVATAR } from "./picture.js";
import * as home from "./views/home.js";
import * as letters from "./views/letters.js";
import * as someday from "./views/someday.js";
import * as records from "./views/records.js";
import * as admin from "./views/admin.js";

const screen = $("#screen");
const tabs = $("#tabs");
// Only with the local test accounts: on the real site this would skip the countdown.
const preview = EMU && new URLSearchParams(location.search).has("preview");

initTheme();
initPlayer();

/* One listener for every song row anywhere. */
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-queue-all]")) return showQueue(e.target.closest("[data-queue-all]"));
  const b = e.target.closest("[data-play-song]");
  if (!b) return;
  try {
    // One of a day's songs: from there on. Any other is alone.
    if (b.dataset.at) play(JSON.parse(b.closest("[data-queue]").dataset.queue), +b.dataset.at);
    else play(JSON.parse(b.dataset.playSong));
  } catch {}
});

/* ---------------- screens outside the app ---------------- */

function full(html, cls = "") {
  tabs.hidden = true;
  document.body.classList.remove("in-app");
  screen.className = "screen screen-full " + cls;
  screen.innerHTML = html;
}

function notConfigured() {
  full(`
    <div class="center-stack">
      <p class="eyebrow">Until Utopia · Side C</p>
      <h1 class="title">Not connected yet</h1>
      <p class="muted">Paste the Firebase web config into <code>assets/js/firebase-config.js</code>, then reload.</p>
      <p class="muted small">Testing locally? Add <code>?emu</code> to use the emulators.</p>
    </div>`);
}

function signInScreen(msg = "") {
  full(
    `
    <form class="center-stack signin" id="signin" autocomplete="on">
      <div class="envelope-art" aria-hidden="true"><span class="seal" style="--seal:#c0516e;--size:46px"><span>♥</span></span></div>
      <p class="eyebrow">Until Utopia · Side C</p>
      <h1 class="title">The mailbox</h1>
      <p class="muted">Your username and password are the ones ${esc(NAMES.maz)} sent you.</p>
      <label class="field">
        <span>Username</span>
        <input name="username" id="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required />
      </label>
      <label class="field">
        <span>Password</span>
        <input name="password" id="password" type="password" autocomplete="current-password" required />
      </label>
      <p class="form-msg" id="signin-msg" role="alert">${esc(msg)}</p>
      <button class="btn btn-primary btn-block" type="submit">Open it</button>
      ${EMU ? `<p class="muted small">emulator mode</p>` : ""}
    </form>`,
    "screen-signin",
  );
  $("#signin").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("button[type=submit]", e.target);
    const m = $("#signin-msg");
    btn.disabled = true;
    m.textContent = "";
    try {
      await signInWithEmailAndPassword(auth, toEmail($("#username").value), $("#password").value);
    } catch (err) {
      const code = err.code || "";
      m.textContent =
        code.includes("network") ? "No connection right now. Try again in a moment." : code.includes("too-many") ? "Too many tries. Wait a little, then try again." : "That username and password don't match.";
      btn.disabled = false;
    }
  });
}

function passwordScreen(user) {
  full(
    `
    <form class="center-stack signin" id="newpass">
      <p class="eyebrow">first time here</p>
      <h1 class="title">Choose your own password</h1>
      <p class="muted">The one you were given was only to get in. Pick one only you know.</p>
      <input type="text" name="username" autocomplete="username" value="${esc((user.email || "").split("@")[0])}" hidden />
      <label class="field">
        <span>New password <span class="muted">(8 characters or more)</span></span>
        <input id="np1" type="password" autocomplete="new-password" minlength="8" required />
      </label>
      <label class="field">
        <span>Once more</span>
        <input id="np2" type="password" autocomplete="new-password" minlength="8" required />
      </label>
      <p class="form-msg" id="np-msg" role="alert"></p>
      <button class="btn btn-primary btn-block" type="submit">Save it</button>
      <button class="btn btn-quiet btn-block" type="button" id="np-out">Sign out</button>
    </form>`,
    "screen-signin",
  );
  $("#np-out").onclick = () => signOut(auth);
  $("#newpass").addEventListener("input", () => ($("#np-msg").textContent = ""));
  $("#newpass").addEventListener("submit", async (e) => {
    e.preventDefault();
    const a = $("#np1").value;
    const b = $("#np2").value;
    const m = $("#np-msg");
    if (a.length < 8) return (m.textContent = "At least 8 characters.");
    if (a !== b) return (m.textContent = "Those two don't match.");
    const btn = $("button[type=submit]", e.target);
    btn.disabled = true;
    try {
      await updatePassword(user, a);
      const p = people(user.uid);
      await setDoc(doc(db, "users", user.uid), {
        username: (user.email || "").split("@")[0],
        displayName: p.isMaz ? NAMES.maz : NAMES.nena,
        createdAt: serverTimestamp(),
      });
      enter(user);
    } catch (err) {
      btn.disabled = false;
      m.textContent =
        err.code === "auth/requires-recent-login" ? "For safety, sign out and back in, then choose it again." : err.code === "auth/weak-password" ? "Pick a longer one." : "That didn't save. Try again.";
    }
  });
}

function strangerScreen() {
  full(`
    <div class="center-stack">
      <h1 class="title">This mailbox is for two</h1>
      <p class="muted">This account isn't one of them. (Maz: paste both UIDs into <code>assets/js/config.js</code>.)</p>
      <button class="btn btn-quiet" id="out">Sign out</button>
    </div>`);
  $("#out").onclick = () => signOut(auth);
}

let stopCountdown = () => {};
let stage = ""; // where Nena is: "" (loading), countdown, opening, card, app
/* The launch is still ahead, so an earlier opening was only a test: keep the real one for the night. */
function keepForTheNight() {
  if (serverNow() >= savedLaunch()) return;
  store.set("opened-c", false);
  store.set("how-seen", false);
}

function countdownScreen() {
  stopCountdown();
  holding++;
  stage = "countdown";
  keepForTheNight();
  if (S.guard && !clockSure()) askClock(); // so it counts down to the real moment, whatever this phone's clock says
  full("", "screen-launch");
  stopCountdown = mountCountdown(screen, {
    settings: settingsSheet,
    onOpen: (why) => {
      // Long past the moment means the phone was asleep: the date may have moved since.
      if (why !== "day" && serverNow() - launchAt() > 5000) doubtLaunch();
      if (why === "day" || serverNow() < launchAt()) countdownScreen();
      else letIn();
    },
  });
}

/* It's open for her: the seal, the card, or straight Home if she has done those. */
async function letIn() {
  closeNight();
  if (S.guard && !store.get("opened-c", false) && !clockSure() && !(await really())) return;
  const first = !store.get("how-seen", false) && serverNow() - launchAt() < 14 * 864e5;
  if (!first) {
    store.set("opened-c", true); // no need to ask again next time
    startApp();
  }
  else if (store.get("opened-c", false)) howScreen();
  else openingScreen();
}

/* This phone says it's time. The letters open by the server's clock, so ask it before saying so:
   true when it is. Otherwise it's back to the countdown, which now knows the right time. */
let holding = 0;
async function really() {
  const mine = ++holding;
  stopCountdown();
  stage = "hold";
  const show = (note = "") => {
    if (mine !== holding || $("#hold")) return void ($("#hold") && note && ($("#hold").textContent = note));
    full(`<div class="center-stack launch"><p class="eyebrow">Until Utopia</p><h1 class="title">any second now</h1><p class="muted" id="hold" role="status">${esc(note)}</p></div>`, "screen-launch");
  };
  const soon = setTimeout(show, 900);
  while (!(await askClock())) {
    if (mine !== holding) return false;
    show("It opens as soon as there's a connection.");
    await new Promise((r) => {
      const t = setTimeout(r, 5000);
      addEventListener("online", () => (clearTimeout(t), r()), { once: true });
    });
    if (mine !== holding) return false;
  }
  clearTimeout(soon);
  if (mine !== holding) return false;
  if (serverNow() >= launchAt()) return true;
  countdownScreen();
  return false;
}

/* The launch date changed, or the server confirmed it. */
function checkLaunch() {
  if (!S.guard || !stage) return;
  keepForTheNight();
  const ahead = serverNow() < launchAt();
  if (!ahead && stage === "countdown") letIn();
  else if (ahead && stage !== "countdown") {
    // It isn't time after all: back to waiting.
    if (current && current.unmount) current.unmount();
    current = null;
    appStarted = false;
    closeAllSheets();
    countdownScreen();
  }
}

/* The seal she breaks to get in, once per device. */
function openingScreen() {
  stopCountdown();
  stage = "opening";
  // Midnight clears whatever is open, except something she's in the middle of writing.
  if (!$$(".sheet textarea").some((t) => t.value.trim())) closeAllSheets();
  checkDay();
  full("", "screen-launch");
  mountOpening(screen, {
    onDone: () => {
      if (stage !== "opening") return; // sent back to the countdown while the seal was breaking
      store.set("opened-c", true);
      howScreen();
    },
  });
}

/* Once, between the seal and Home. */
function howScreen(done) {
  stage = "card";
  full("", "screen-launch");
  scrollTo(0, 0);
  mountHow(screen, {
    onDone:
      done ||
      (() => {
        store.set("how-seen", true);
        startApp();
      }),
  });
}

/* Maz stepping out of the app, to look at her screens or to wait at the door. */
function stepOut() {
  if (current && current.unmount) current.unmount();
  current = null;
  full("", "screen-launch");
  scrollTo(0, 0);
}
const back = () => {
  if (appStarted) route();
};

/* In the last hour he can wait on the countdown too. When it opens, he's back on Home. */
function waitAtTheDoor() {
  if (!appStarted || !S.p.isMaz) return;
  stopCountdown();
  stepOut();
  stopCountdown = mountCountdown(screen, {
    settings: settingsSheet,
    back,
    backLabel: "Home",
    door: true,
    onOpen: (why) => {
      if (why === "day") return waitAtTheDoor();
      checkDay();
      back();
    },
  });
}

/* Maz can look at both from the admin sheet. */
addEventListener("b2b:preview", (e) => {
  if (!appStarted || !S.p.isMaz) return;
  stepOut();
  if (e.detail === "opening") mountOpening(screen, { onDone: () => howScreen(back) });
  else stopCountdown = mountCountdown(screen, { settings: settingsSheet, onOpen: back, back });
});

/* ---------------- the app ---------------- */

const routes = { home, letters, someday, records, admin };
const RECORDS = ["sky", "birthday", "side-c", "our-songs"]; // pages of Records with an address of their own
let current = null;
let appStarted = false;

function parseRoute() {
  const [, name = "home", ...rest] = (location.hash || "#/home").split("/");
  return { name: routes[name] || RECORDS.includes(name) ? name : "home", rest };
}

function route() {
  if (!appStarted) return;
  // Coming back from the countdown: it stops, the tabs return.
  stopCountdown();
  tabs.hidden = false;
  document.body.classList.add("in-app");
  const r = parseRoute();
  let view = routes[r.name];
  let arg = r.rest;
  if (RECORDS.includes(r.name)) {
    view = records;
    arg = [r.name];
  }
  if (r.name === "admin" && !S.p.isMaz) {
    location.hash = "#/home";
    return;
  }
  if (current && current.unmount) current.unmount();
  current = view;
  screen.className = "screen";
  screen.scrollTop = 0;
  window.scrollTo(0, 0);
  const tabName = RECORDS.includes(r.name) ? "records" : r.name === "admin" ? "home" : r.name;
  $$("#tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === tabName));
  $$("#tabs a").forEach((a) => (a.dataset.tab === tabName ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  view.mount(screen, { arg, settings: settingsSheet, door: waitAtTheDoor });
  const name = r.name !== "home" && $("h1", screen);
  document.title = name ? `${name.textContent} · Until Utopia` : "Until Utopia";
  remark();
}

onChange((what) => {
  if (what === "settings" || what === "launch") checkLaunch();
  if (!appStarted || what === "launch") return;
  if (what === "daily") markPresence();
  if (current && current.update) current.update(what);
  remark();
});

function startApp() {
  sendPage(); // a Meanwhile page that waited for a connection
  if (appStarted) return;
  appStarted = true;
  stage = "app";
  stopCountdown();
  tabs.hidden = false;
  document.body.classList.add("in-app");
  startVisit();
  checkDay();
  markPresence();
  route();
}

let moving = 0;
addEventListener("hashchange", async () => {
  const id = ++moving;
  closeAllSheets();
  const inTabs = !!document.activeElement.closest(".subtabs");
  // Something typed that isn't saved (the admin sheet): asked before it goes.
  if (appStarted && current && current.mayLeave && routes[parseRoute().name] !== current) {
    const yes = await current.mayLeave();
    if (id !== moving) return;
    if (!yes) return void history.pushState(null, "", "#/admin");
  }
  route();
  // What was tapped may be gone now: go on from the page, not from the very top.
  if (appStarted && document.activeElement === document.body) (inTabs && $(".subtabs .on", screen) || screen).focus({ preventScroll: true });
});

let hiddenAt = Date.now();
document.addEventListener("visibilitychange", () => {
  if (!appStarted) return;
  if (document.visibilityState === "hidden") {
    hiddenAt = Date.now();
    endVisit();
    return;
  }
  // Coming back after a while counts as a new visit, so new things show as new.
  if (Date.now() - hiddenAt > 10 * 6e4) {
    startVisit();
    if (current && current.update) current.update("visit");
    loadDaily(true); // a song picked meanwhile
  } else checkDay();
  markPresence();
});

/* ---------------- settings sheet ---------------- */

const OFFLINE = "No connection right now. Try again when you're back online.";

/* My name and picture. The other one's are theirs to change. */
function mountMe(el) {
  const uid = S.user.uid;
  mountPicture($("#me-pic", el), {
    limits: AVATAR,
    shown: () => S.p.face(uid, "face-lg"),
    has: () => !!avatarOf(uid),
    set: async (avatar) => {
      if (!navigator.onLine) return OFFLINE;
      if (!(await saveProfile({ avatar }))) return "That didn't save. Try again.";
      return avatar ? "Saved" : "Removed";
    },
  });
  const box = $("#me-name", el);
  const save = $("#me-save", el);
  const msg = $("#me-msg", el);
  const ready = () => (save.disabled = !cleanName(box.value) || cleanName(box.value) === plainName(uid));
  box.oninput = () => {
    msg.textContent = "";
    ready();
  };
  $("#me-form", el).onsubmit = async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const name = cleanName(box.value);
    if (!navigator.onLine) return void (msg.textContent = OFFLINE);
    save.disabled = true;
    msg.textContent = "";
    if (await saveProfile({ name })) {
      if (cleanName(box.value) === name) box.value = name;
      toast("Your name is saved");
    } else msg.textContent = "That didn't save. Try again.";
    ready();
  };
}

const NEW_DOT = `<i class="new-dot" role="img" aria-label="something new"></i>`;

export function settingsSheet() {
  const pref = themePref();
  const s = openSheet(
    `<h3 class="sheet-title">Settings</h3>
     <section class="me" aria-label="You">
       <div class="field"><span>Your picture</span><div id="me-pic"></div></div>
       <form id="me-form">
         <label class="field"><span>Your name</span>
           <span class="me-row"><input id="me-name" maxlength="${MAX_NAME}" autocomplete="off" value="${esc(plainName(S.user.uid))}" /><button class="btn btn-quiet" type="submit" id="me-save" disabled>Save</button></span></label>
         <p class="muted small">You still sign in as <b><bdi>${esc((S.user.email || "").split("@")[0])}</bdi></b>.</p>
         <p class="form-msg" id="me-msg" role="alert"></p>
       </form>
     </section>
     <div class="field">
       <span>Theme</span>
       <div class="chips" role="radiogroup" aria-label="Theme">
         ${["auto", "paper", "ink"]
           .map((t) => `<button class="chip${pref === t ? " on" : ""}" role="radio" aria-checked="${pref === t}" data-theme-pick="${t}">${t === "auto" ? "Auto (by the clock)" : t === "paper" ? "Paper" : "Ink"}</button>`)
           .join("")}
       </div>
     </div>
     <div class="field">
       <span>Text size</span>
       <div class="chips" role="radiogroup" aria-label="Text size">
         ${Object.entries(SIZES)
           .map(([k, name]) => `<button class="chip${textPref() === k ? " on" : ""}" role="radio" aria-checked="${textPref() === k}" data-text-pick="${k}">${name}</button>`)
           .join("")}
       </div>
     </div>
     ${pushReady() ? `<button class="btn btn-quiet btn-block" id="open-bell">Notifications</button>` : ""}
     ${appStarted ? `<button class="btn btn-quiet btn-block" id="open-how">How this place works</button>` : ""}
     ${appStarted ? `<button class="btn btn-quiet btn-block" id="open-copy">Keep a copy</button>` : ""}
     ${appStarted && S.p.isNena ? `<button class="btn btn-quiet btn-block" id="open-suggest">Suggest something for this place</button>` : ""}
     <details class="fold">
       <summary>Change password</summary>
       <form id="cp">
         <label class="field"><span>Current password</span><input id="cp0" type="password" autocomplete="current-password" required /></label>
         <label class="field"><span>New password</span><input id="cp1" type="password" autocomplete="new-password" minlength="8" required /></label>
         <p class="form-msg" id="cp-msg" role="alert"></p>
         <button class="btn btn-primary" type="submit">Change it</button>
       </form>
     </details>
     ${S.p && S.p.isMaz ? `<a class="btn btn-quiet btn-block" href="#/admin">Admin sheet${newSuggestion() ? NEW_DOT : ""}</a>` : ""}
     <button class="btn btn-quiet btn-block" id="sign-out">Sign out</button>`,
    { label: "Settings" },
  );
  mountMe(s.el);
  const choice = (name, set) => {
    const all = $$(`[data-${name}]`, s.el);
    all.forEach(
      (b) =>
        (b.onclick = () => {
          set(b.getAttribute("data-" + name));
          all.forEach((x) => {
            x.classList.toggle("on", x === b);
            x.setAttribute("aria-checked", x === b);
          });
        }),
    );
  };
  choice("theme-pick", setThemePref);
  choice("text-pick", (v) => {
    setTextPref(v);
    $(`[data-text-pick="${v}"]`, s.el).scrollIntoView({ block: "nearest" }); // the sheet grew
  });
  if ($("#open-bell", s.el))
    $("#open-bell", s.el).onclick = () => {
      s.close();
      if (canInstall()) installSheet();
      else notificationsSheet();
    };
  if ($("#open-how", s.el))
    $("#open-how", s.el).onclick = () => {
      s.close();
      howSheet();
    };
  if ($("#open-copy", s.el))
    $("#open-copy", s.el).onclick = () => {
      s.close();
      copySheet();
    };
  if ($("#open-suggest", s.el))
    $("#open-suggest", s.el).onclick = () => {
      s.close();
      suggestSheet();
    };
  $("#sign-out", s.el).onclick = async () => {
    const uid = S.user.uid;
    const answer = await mayLeave();
    if (!answer) return;
    s.close();
    await stopUploads();
    await disconnect();
    closePlayer();
    forgetRecordings();
    forgetOpened();
    forgetDrafts();
    leaving = true;
    try {
      await signOut(auth);
    } catch (e) {
      leaving = false;
      throw e;
    }
    // Nothing of theirs stays on the phone. Then a fresh page.
    forgetPrivate(answer === "keep" ? "" : uid);
    await forgetSaved();
    location.replace(location.pathname + location.search);
  };
  $("#cp", s.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const m = $("#cp-msg", s.el);
    const n = $("#cp1", s.el).value;
    if (n.length < 8) return (m.textContent = "At least 8 characters.");
    try {
      const u = auth.currentUser;
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, $("#cp0", s.el).value));
      await updatePassword(u, n);
      s.close();
      toast("Password changed");
    } catch (err) {
      m.textContent = err.code && err.code.includes("credential") ? "The current password isn't right." : "That didn't work. Try again.";
    }
  });
}

/* Signing out takes what's saved on this phone with it, so ask when something would be lost.
   False: stay. "keep": what isn't sent waits here, only for whoever wrote it. */
let leaving = false;
async function mayLeave() {
  const { letters, more } = unsent();
  const done = await Promise.race([waitForPendingWrites(db).then(() => true, () => true), new Promise((r) => setTimeout(() => r(false), navigator.onLine ? 2500 : 300))]);
  if (!letters && !more && done) return true;
  const lost = !done && "Something you did without a connection hasn't been saved yet. It would be lost.";
  if (!letters && !more) return ask("Sign out now?", { yes: "Sign out", no: "Stay", detail: lost });
  return new Promise((resolve) => {
    const what = letters > 1 ? "The letters you haven't sent are" : letters ? "The letter you haven't sent is" : "Some words you haven't sent are";
    const s = openSheet(
      `<h3 class="sheet-title">Sign out now?</h3>
       <p class="muted">${what} only on this phone. Keep ${letters === 1 ? "it" : "them"} here for when you sign in again?</p>
       ${lost ? `<p class="muted">${esc(lost)}</p>` : ""}
       <button class="btn btn-primary btn-block" data-go="keep">Keep and sign out</button>
       <button class="btn btn-quiet btn-block" data-go="delete">Delete and sign out</button>
       <button class="btn btn-quiet btn-block" data-close>Stay</button>`,
      { className: "sheet-small", label: "Sign out now?", onClose: () => resolve(false) },
    );
    $$("[data-go]", s.el).forEach(
      (b) =>
        (b.onclick = () => {
          resolve(b.dataset.go);
          s.close();
        }),
    );
  });
}

/* ---------------- auth flow ---------------- */

async function enter(user) {
  S.user = user;
  S.p = people(user.uid);
  S.guard = S.p.isNena && !preview;
  adoptOldDraft(() => doc(collection(db, "letters")).id);
  watchSettings();
  // Enough to decide on the launch lock? For Nena, a saved date that has passed needs
  // the server's word, unless she has been in since the real night.
  const known = () =>
    S.settingsLoaded &&
    (!S.guard || launchSure() || serverNow() < savedLaunch() || (serverNow() >= launchAt() && store.get("opened-c", false) && store.get("how-seen", false)));
  await new Promise((resolve) => {
    let timer;
    const off = onChange(() => {
      if (!known()) return;
      clearTimeout(timer);
      off();
      resolve();
    });
    timer = setTimeout(() => (off(), resolve()), 4000);
  });
  if (S.user !== user) return;
  watchAll();
  alsoStop(watchWhys());
  if (S.p.isMaz) alsoStop(watchSuggestions());
  if (S.p.isMaz && RECORDINGS) setTimeout(() => S.user === user && checkShelf(), 6000); // once the page has settled
  checkPush();
  // So the phone doesn't clear it by itself when space is short. (Elsewhere a browser might ask about it.)
  if ((standalone() || isIOS()) && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if (!S.guard) startApp();
  else if (serverNow() < launchAt()) countdownScreen();
  else letIn();
}

async function start() {
  await ready;
  onAuthStateChanged(auth, async (user) => {
    stopAll();
    appStarted = false;
    stage = "";
    holding++;
    closeNight();
    current = null;
    stopCountdown();
    closeAllSheets();
    if (!user) {
      const had = !!S.user && localStorage.getItem("b2b:wipe") === "1";
      S.user = null;
      S.p = null;
      if (leaving) return full(`<div class="boot"><p class="muted">signing out…</p></div>`); // a fresh page is on its way
      if (had) return location.reload(); // signed out in another tab: what's saved can only be cleared once this page lets go of it
      return signInScreen();
    }
    const p = people(user.uid);
    if (!p.known) return strangerScreen();
    let profile = null;
    try {
      profile = await getDoc(doc(db, "users", user.uid));
    } catch (e) {
      console.warn(e);
    }
    if (!profile || !profile.exists()) {
      // Offline with no cached profile: let them in rather than loop.
      if (profile === null && !navigator.onLine) return enter(user);
      return passwordScreen(user);
    }
    enter(user);
  });
}

/* On an iPhone in the browser, the Home Screen steps come before anything else.
   Skipping lasts until the page is opened afresh. */
const SKIP = "b2b:install-skipped";
let skipped = false;
try {
  skipped = sessionStorage.getItem(SKIP) === "1";
} catch {}
if (!configured) {
  notConfigured();
} else if (canInstall() && !skipped) {
  full("", "screen-launch");
  mountInstall(screen, {
    onSkip: () => {
      try {
        sessionStorage.setItem(SKIP, "1");
      } catch {}
      scrollTo(0, 0);
      start();
    },
  });
} else {
  start();
}

if ("serviceWorker" in navigator && !EMU && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}


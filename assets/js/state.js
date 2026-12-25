/* Live data shared by every screen. Ungated collections are listened to;
   gated documents are read by id only (see b2b-firebase). */
import { db, doc, collection, onSnapshot, getDoc, getDocFromServer, setDoc, serverTimestamp, increment, query, orderBy, Timestamp, runTransaction } from "./fb.js";
import { dayKey, midnightOf } from "./time.js";
import { DEFAULT_LAUNCH } from "./config.js";
import { isDenied } from "./ui.js";
import { herPicks, forSongOfDay } from "./picks.js";
import { takeProfiles, plainName, avatarOf } from "./names.js";

export const S = {
  user: null,
  p: null, // people(uid)
  settings: null,
  settingsLoaded: false,
  settingsKnown: false, // really read, or the server says there are none: only then may a form save over them
  guard: false, // Nena: don't open on an unconfirmed launch date
  letters: [],
  lettersLoaded: false,
  someday: [],
  somedayLoaded: false,
  stars: [],
  starsLoaded: false,
  presence: {},
  songOfDay: undefined, // undefined = loading, null = none
  line: undefined, // undefined = loading, null = none
  herLine: undefined, // hers for Maz; null = none, or not open yet (he can't tell which)
  today: dayKey(),
};

const subs = new Set();
export const onChange = (fn) => (subs.add(fn), () => subs.delete(fn));
const queued = new Set();
export function emit(what = "") {
  queued.add(what);
  if (queued.size > 1) return;
  queueMicrotask(() => {
    const all = [...queued];
    queued.clear();
    for (const w of all)
      for (const fn of [...subs]) {
        try {
          fn(w);
        } catch (e) {
          console.error(e);
        }
      }
  });
}

const toDate = (t) => (t && t.toDate ? t.toDate() : t instanceof Date ? t : null);
export { toDate };

/* The launch date. This phone's saved copy can be old, so for Nena (S.guard) a
   saved date that has passed only counts once the server has confirmed it. Until
   then she is waiting for DEFAULT_LAUNCH; from that night on the saved copy is
   enough, so it still opens without a connection. */
export const savedLaunch = () => toDate(S.settings && S.settings.launchAt) || midnightOf(DEFAULT_LAUNCH);
/* The server's clock against this phone's. The letters stay locked until the server says it's time, so a
   phone that runs fast mustn't open the mailbox before that. */
let skew = 0;
let clockAt = null; // when they were compared: this phone's clock against how long the page has been open
const running = () => Date.now() - performance.now();
export const serverNow = () => Date.now() + skew;
/** `ms`: the server's clock minus this one's, as an answer from the server came back. */
export function takeClock(ms) {
  // An answer takes a moment, so it always says a little less than the truth: the highest is the best.
  if (!clockSure() || ms > skew || skew - ms > 3000) skew = ms;
  clockAt = running();
}
/** Compared since the page was opened, and the phone's clock wasn't changed after that. */
export const clockSure = () => clockAt !== null && Math.abs(running() - clockAt) < 20000;

let sure = null; // the launch date the server last confirmed (ms)
let sureAt = 0; // when it did
export const launchSure = () => sure === savedLaunch().getTime();
export function launchAt() {
  const saved = savedLaunch();
  const real = midnightOf(DEFAULT_LAUNCH);
  const now = serverNow();
  return S.guard && saved <= now && now < real && !launchSure() ? real : saved;
}

function takeSettings(snap) {
  const fromServer = !snap.metadata.fromCache;
  const data = snap.exists() ? snap.data() : null;
  const changed = !S.settingsLoaded || JSON.stringify(data) !== JSON.stringify(S.settings);
  const wasSure = launchSure();
  S.settings = data;
  S.settingsLoaded = true;
  const news = !S.settingsKnown && (!!data || fromServer);
  if (news) S.settingsKnown = true;
  if (fromServer) {
    sure = savedLaunch().getTime();
    sureAt = Date.now();
  }
  if (changed || news) emit("settings");
  else if (S.guard && fromServer && !wasSure) emit("launch");
}

/* The phone slept through the moment: what it knew may be old, so ask again. */
let asking = 0;
export function doubtLaunch() {
  if (!S.guard || serverNow() >= midnightOf(DEFAULT_LAUNCH) || sureAt >= savedLaunch()) return;
  sure = null;
  const id = ++asking;
  const ask = () => {
    if (id !== asking || launchSure()) return;
    getDocFromServer(doc(db, "settings", "main"))
      .then((snap) => id === asking && takeSettings(snap))
      .catch(() => setTimeout(ask, 5000));
  };
  ask();
}
export function birthdayAt() {
  return toDate(S.settings && S.settings.birthdayAt);
}
export function birthdayOpen(now = new Date()) {
  if (!S.settings) return false;
  if (S.settings.birthdayUnlocked === true) return true;
  const b = birthdayAt();
  return !!b && now >= b;
}

let unsubs = [];
export function stopAll() {
  unsubs.forEach((u) => u());
  unsubs = [];
  asking++;
}

export const alsoStop = (off) => unsubs.push(off);

export function watchSettings() {
  S.settings = null;
  S.settingsLoaded = false;
  S.settingsKnown = false;
  sure = null;
  unsubs.push(
    onSnapshot(
      doc(db, "settings", "main"),
      // Also says when the server agrees with the saved copy.
      { includeMetadataChanges: true },
      takeSettings,
      () => {
        S.settingsLoaded = true;
        emit("settings");
      },
    ),
    // Names and pictures: from the very start, so the countdown and the opening have them too.
    onSnapshot(
      collection(db, "profiles"),
      (snap) => takeProfiles(snap.docs.map((d) => ({ ...d.data(), id: d.id })), !snap.metadata.fromCache) && emit("profiles"),
      (e) => console.warn("profiles", e),
    ),
  );
}

/** Change my own name ({ name }) or picture ({ avatar }, "" takes it away). It saves now or says no. */
export async function saveProfile(change) {
  if (!navigator.onLine) return false;
  const uid = S.user.uid;
  const next = { name: plainName(uid), avatar: avatarOf(uid) };
  try {
    await Promise.race([
      runTransaction(db, async (tx) => {
        // The newest copy: the other half may have been changed on another device.
        const now = await tx.get(doc(db, "profiles", uid));
        if (now.exists()) Object.assign(next, { avatar: "" }, now.data());
        Object.assign(next, change);
        tx.set(doc(db, "profiles", uid), { name: next.name, ...(next.avatar ? { avatar: next.avatar } : {}), updatedAt: serverTimestamp() });
      }),
      new Promise((_, no) => setTimeout(() => no(new Error("no answer")), 20000)),
    ]);
  } catch (e) {
    console.warn("profile", e);
    return false;
  }
  if (S.user && S.user.uid === uid && takeProfiles([{ id: uid, name: next.name, avatar: next.avatar }], false)) emit("profiles");
  return true;
}

export function watchAll() {
  const fail = (what) => (e) => {
    console.warn(what, e);
    S[what + "Loaded"] = true;
    emit(what);
  };
  unsubs.push(
    onSnapshot(
      query(collection(db, "letters"), orderBy("createdAt", "desc")),
      (snap) => {
        S.letters = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
        S.lettersLoaded = true;
        emit("letters");
      },
      fail("letters"),
    ),
    onSnapshot(
      query(collection(db, "someday"), orderBy("createdAt", "asc")),
      (snap) => {
        S.someday = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
        S.somedayLoaded = true;
        emit("someday");
      },
      fail("someday"),
    ),
    onSnapshot(
      collection(db, "stars"),
      (snap) => {
        S.stars = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        S.starsLoaded = true;
        emit("stars");
      },
      fail("stars"),
    ),
    onSnapshot(
      collection(db, "presence"),
      (snap) => {
        S.presence = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
        emit("presence");
      },
      (e) => console.warn("presence", e),
    ),
  );
  loadDaily();
}

/** Song of the day and today's line (both per day, by id). */
let retryTimer;

/* Read a document that opens at a midnight. The live connection can keep judging
   "is it time yet?" by the moment it began, so after a refusal ask once more
   outside it: a transaction's read is a fresh request (stopped before it commits). */
export async function readOpened(ref) {
  try {
    return await getDoc(ref);
  } catch (e) {
    if (!isDenied(e)) throw e;
    const stop = new Error("read only");
    let snap;
    try {
      await runTransaction(db, async (tx) => {
        snap = await tx.get(ref);
        throw stop;
      });
    } catch (err) {
      if (err !== stop) throw err;
    }
    return snap;
  }
}

export async function loadDaily(again = false) {
  const key = dayKey();
  if (S.today !== key) S.songOfDay = undefined; // yesterday's pick isn't today's
  S.today = key;
  clearTimeout(retryTimer);
  const before = JSON.stringify([S.songOfDay, S.line, S.herLine]);
  let early = false;
  // For him hers opens at midnight too.
  const sod = (S.p.isMaz ? readOpened : getDoc)(doc(db, "songOfDay", key))
    .then((s) => (S.songOfDay = s.exists() ? s.data() : null))
    .catch((e) => {
      if (isDenied(e)) early = early || Date.now() - midnightOf(key) < 15 * 6e4;
      S.songOfDay = null;
    });
  const line = readOpened(doc(db, "lines", key))
    .then((s) => (S.line = s.exists() ? s.data() : null))
    .catch((e) => {
      // Right after midnight a phone clock that runs fast asks too early: ask again.
      if (isDenied(e)) early = early || Date.now() - midnightOf(key) < 15 * 6e4;
      else console.warn(e);
      S.line = null;
    });
  // Only Maz asks for hers. "None" and "not yet" are the same answer.
  if (!S.p.isMaz) S.herLine = null;
  const hers = S.p.isMaz
    ? readOpened(doc(db, "herLines", key))
        .then((s) => (S.herLine = s.exists() ? s.data() : null))
        .catch((e) => {
          if (isDenied(e)) early = early || Date.now() - midnightOf(key) < 4 * 6e4;
          else console.warn(e);
          S.herLine = null;
        })
    : null;
  await Promise.allSettled([sod, line, hers]);
  if (early && S.user) retryTimer = setTimeout(() => loadDaily(true), 20000);
  // Asking again and hearing the same thing changes nothing on screen.
  if (!again || before !== JSON.stringify([S.songOfDay, S.line, S.herLine])) emit("daily");
}

/* A new day while the app is open (or woken from the background): refresh. */
export function checkDay() {
  if (S.user && dayKey() !== S.today) loadDaily();
}
setInterval(checkDay, 30000);

export async function markPresence() {
  if (!S.user) return;
  const key = dayKey();
  const mine = S.presence[S.user.uid];
  if (mine && mine.day === key) return;
  try {
    await setDoc(doc(db, "presence", S.user.uid), { day: key });
  } catch (e) {
    console.warn("presence", e);
  }
}

/** What she picked for a day, as it is now. Throws when it can't be known: saving would lose the others. */
export async function picksFor(day) {
  if (!navigator.onLine) throw new Error("offline");
  const snap = await Promise.race([getDoc(doc(db, "songOfDay", day)), new Promise((_, no) => setTimeout(() => no(new Error("no answer")), 8000))]);
  return snap.exists() ? herPicks(snap.data()) : [];
}

/** Save the songs for a day (Nena). It either saves now or says no: nothing is sent late. */
export async function setSongs(day, songs) {
  if (!navigator.onLine) return false;
  const picks = forSongOfDay(songs);
  const data = { ...picks, by: S.user.uid, at: serverTimestamp() };
  try {
    await Promise.race([
      runTransaction(db, async (tx) => void tx.set(doc(db, "songOfDay", day), data)),
      new Promise((_, no) => setTimeout(() => no(new Error("no answer")), 12000)),
    ]);
  } catch (e) {
    console.warn("song", e);
    return false;
  }
  getDoc(doc(db, "songOfDay", day)).catch(() => {}); // a transaction leaves no copy on the phone: without a connection it would be missing
  if (day === S.today) S.songOfDay = { ...picks, by: S.user.uid };
  return true;
}

/** One star from me today (also used by the ★ stamp). */
export async function addStar(n = 1) {
  const key = dayKey();
  const uid = S.user.uid;
  await setDoc(doc(db, "stars", `${key}_${uid}`), { by: uid, day: key, count: increment(n) }, { merge: true });
}

export const totalStars = () => S.stars.reduce((a, s) => a + (s.count || 0), 0);

export const ts = (d) => Timestamp.fromDate(d);

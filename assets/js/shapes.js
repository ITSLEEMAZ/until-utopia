/* Drawings in the sky: one a day from each, made with a finger.
     shapes/{YYYY-MM-DD}_{uid}   { by, day, art, text, unlockAt }   `art`: see ink.js; words are only Maz's
     joined/{uid}                { ids: [...] }   which ones this person has watched; nobody else can read it
   Before the mailbox opens a drawing is left for a night to come, and until that midnight the other gets the
   same refusal as for one that doesn't exist. After that it's for the day itself: it goes up at once.
   They all hang in Our sky. */
import { S, ts, launchAt, serverNow, emit, alsoStop } from "./state.js";
import { store, isDenied, rng, hash } from "./ui.js";
import { dayKey, addDays, midnightOf } from "./time.js";
import { SHAPES } from "./config.js";
import { pack, unpack, edges } from "./ink.js";
import { db, doc, collection, getDoc, getDocFromCache, getDocs, getDocsFromServer, setDoc, query, where, runTransaction, onSnapshot } from "./fb.js";

export const MAX_TEXT = 140;

const ID = /^(\d{4}-\d{2}-\d{2})_(.+)$/;
/* From before v32: up to twelve stars on a grid of 40 by 56, joined with lines. */
const dots = (d) => {
  const p = (Array.isArray(d.points) ? d.points : []).filter((n) => Number.isInteger(n) && n >= 0 && n < 2240).slice(0, 12).map((n) => ({ x: (n % 40) * 2.5, y: Math.floor(n / 40) * 2.5, t: 160 }));
  return p.length < 3 ? [] : [{ c: 1, w: 0, p: d.closed === true ? [...p, p[0]] : p }];
};
function tidy(id, d) {
  const [, day, by] = id.match(ID) || [];
  const lines = d.art ? unpack(d.art) : dots(d);
  return { id, day, by, lines, text: String(d.text || "").slice(0, MAX_TEXT), key: `${id}~${hash(d.art || String(d.points)).toString(36)}` };
}
const ref = (day, uid) => doc(db, "shapes", `${day}_${uid}`);

/** Is it still shut? Then they wait for a midnight. */
export const skyTime = () => SHAPES && serverNow() < launchAt();
/** The nights one can be left for: from the coming midnight to the last one before it opens. */
export function nights() {
  const out = [];
  const end = dayKey(launchAt());
  for (let d = addDays(dayKey(), 1); d < end && out.length < 40; d = addDays(d, 1)) out.push(d);
  return out;
}

/* ---------------- finding the other's ---------------- */

const KNOWN = () => "shapes-none:" + S.user.uid;
const found = new Map(); // id → drawing

export const early = { on: false }; // tonight's was refused just after midnight: ask again in a moment
/** Before it opens: the other's that have come, oldest first. A night that had none is asked for once, never again. */
export async function theirs() {
  if (!SHAPES) return [];
  const uid = S.p.otherUid;
  const today = dayKey();
  const none = new Set(store.get(KNOWN(), []));
  const days = [];
  for (let d = addDays(dayKey(launchAt()), -14); d <= today && d < dayKey(launchAt()); d = addDays(d, 1)) days.push(d);
  const user = S.user;
  early.on = false;
  const got = await Promise.all(
    days.map(async (day) => {
      const id = `${day}_${uid}`;
      if (found.has(id)) return found.get(id);
      if (none.has(day)) return null;
      try {
        const snap = await getDocFromCache(ref(day, uid)).catch(() => getDoc(ref(day, uid)));
        if (!snap.exists()) return null;
        found.set(id, tidy(id, snap.data()));
        return found.get(id);
      } catch (e) {
        // None are added once the night has begun. (Right after midnight this phone may only be early.)
        if (isDenied(e) && serverNow() - midnightOf(day) > 15 * 6e4) none.add(day);
        else if (!isDenied(e)) console.warn("shape", e);
        else if (serverNow() - midnightOf(day) < 5 * 6e4) early.on = true;
        return null;
      }
    }),
  );
  if (S.user !== user) return [];
  store.set(KNOWN(), [...none].filter((d) => days.includes(d)));
  return got.filter((s) => s && s.lines.length);
}

/* Once it's open: the last two weeks, from both, as they come. */
const RECENT = 14;
let recent = null;
let followed = null;
export function followRecent() {
  if (!SHAPES || skyTime() || followed === S.user) return;
  const user = (followed = S.user);
  recent = null;
  alsoStop(
    onSnapshot(
      query(collection(db, "shapes"), where("day", ">=", addDays(dayKey(), -RECENT))),
      (snap) => {
        if (S.user !== user) return;
        recent = snap.docs.map((d) => tidy(d.id, d.data())).filter((s) => s.lines.length).sort((a, b) => (a.id < b.id ? -1 : 1));
        emit("shapes");
      },
      (e) => {
        console.warn("shapes", e);
        if (followed === user) followed = null; // asked again next time
      },
    ),
  );
  alsoStop(() => followed === user && ((followed = null), (recent = null)));
}
const lately = () => (recent || []).filter((s) => s.day >= addDays(dayKey(), -RECENT));
export const recentTheirs = () => lately().filter((s) => s.by === S.p.otherUid);
export const mineToday = () => lately().find((s) => s.by === S.user.uid && s.day === dayKey());

/* Watched, or shown once by itself: kept on this phone, and watched ones also in the database, so the
   app on the Home Screen knows what was done in Safari. */
const list = (k) => store.get(`${k}:${S.user.uid}`, []);
const add = (k, id) => store.set(`${k}:${S.user.uid}`, [...new Set([...list(k), id])].slice(-200));
export const isJoined = (s) => list("shapes-joined").includes(s.key);
export const wasShown = (s) => list("shapes-shown").includes(s.key);
export const markShown = (s) => add("shapes-shown", s.key);

export async function loadJoined() {
  try {
    const snap = await getDoc(doc(db, "joined", S.user.uid));
    for (const id of (snap.exists() && snap.data().ids) || []) add("shapes-joined", id);
  } catch (e) {
    if (!isDenied(e)) console.warn("joined", e);
  }
}
export function markJoined(s) {
  if (s.by === S.user.uid || isJoined(s)) return;
  add("shapes-joined", s.key);
  add("shapes-shown", s.key);
  setDoc(doc(db, "joined", S.user.uid), { ids: list("shapes-joined").slice(-60) }).catch((e) => console.warn("joined", e));
}

/* ---------------- my own ---------------- */

export async function mine() {
  const q = query(collection(db, "shapes"), where("by", "==", S.user.uid));
  const snap = await getDocsFromServer(q).catch(() => getDocs(q));
  return snap.docs.map((d) => tidy(d.id, d.data())).filter((s) => s.lines.length).sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** One a day: "taken" when there's already one from another device. Never sent late. */
export const save = ({ day, lines, text }, was) =>
  runTransaction(db, async (tx) => {
    const r = ref(day, S.user.uid);
    if (day !== was && (await tx.get(r)).exists()) return "taken";
    if (was && day !== was) tx.delete(ref(was, S.user.uid));
    tx.set(r, { by: S.user.uid, day, art: pack(lines), text, unlockAt: ts(midnightOf(day)) });
    return "saved";
  });
export const remove = (day) => runTransaction(db, async (tx) => void tx.delete(ref(day, S.user.uid)));

/* ---------------- in Our sky ---------------- */

/** All of them, once it's open. */
export async function hung() {
  if (!SHAPES || serverNow() < launchAt()) return [];
  const snap = await getDocs(collection(db, "shapes"));
  return snap.docs
    .map((d) => tidy(d.id, d.data()))
    .filter((s) => s.lines.length)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/* Small, each in a spot of its own, the same on both phones. A new one takes the place of the oldest
   that's still up, so the others stay where they are. */
const SPOTS = [7, 1, 11, 3, 9, 5, 13, 0, 8, 2, 12, 4, 10, 6, 14];
export const upNow = (all) => all.map((s, n) => ({ s, n })).slice(-SPOTS.length);
export function hangAt(s, n) {
  const at = SPOTS[n % SPOTS.length];
  const r = rng("shape:" + s.id);
  const { x0, x1, y0, y1 } = edges(s.lines);
  const k = Math.min(22 / Math.max(x1 - x0, 1), 19 / Math.max(y1 - y0, 1), 0.4);
  const cx = 18 + (at % 3) * 32 + (r() - 0.5) * 7;
  const cy = 17 + Math.floor(at / 3) * 26 + (r() - 0.5) * 6;
  return { k, dx: cx - ((x0 + x1) / 2) * k, dy: cy - ((y0 + y1) / 2) * k, box: { x: x0 - 6, y: y0 - 6, w: x1 - x0 + 12, h: y1 - y0 + 12 } };
}

/* Star shapes, before the mailbox opens: one of them draws a few stars, the other joins them on that night.
     shapes/{YYYY-MM-DD}_{uid}   { by, day, points, closed, text, unlockAt }
     joined/{uid}                { ids: [...] }   which ones this person has joined; nobody else can read it
   A shape is written before its midnight and never after. Until then the other gets the same refusal as
   for one that doesn't exist. Once the mailbox is open they all hang in Our sky, and no new ones are made. */
import { S, ts, launchAt, serverNow } from "./state.js";
import { store, isDenied, rng } from "./ui.js";
import { dayKey, addDays, midnightOf } from "./time.js";
import { SHAPES } from "./config.js";
import { db, doc, collection, getDoc, getDocFromCache, getDocs, getDocsFromServer, setDoc, query, where, runTransaction } from "./fb.js";

export const MAX_TEXT = 140;
export const MIN = 3;
export const MAX = 12;
/* The sky is 100 wide and 140 high. A place is one whole number on a grid of 40 by 56. */
export const COLS = 40;
const ROWS = 56;
const CELL = 2.5;
const EDGE = 4; // cells kept free around, so a finger at the side doesn't turn the page
export const APART = 12; // closer than this, a finger can't tell two stars apart

export const at = (p) => ({ x: (p % COLS) * CELL, y: Math.floor(p / COLS) * CELL });
/** The nearest place on the grid. */
export function place(x, y) {
  const c = Math.min(COLS - EDGE, Math.max(EDGE, Math.round(x / CELL)));
  const r = Math.min(ROWS - EDGE, Math.max(EDGE, Math.round(y / CELL)));
  return r * COLS + c;
}
export const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const roomFor = (points, p) => points.every((q) => far(at(p), at(q)) >= APART);

const from = (...xy) => xy.map(([x, y]) => place(x, y));
/** To start from. All closed. */
export const STARTS = {
  heart: from([50, 50], [66, 36], [83, 44], [82, 64], [67, 82], [50, 100], [33, 82], [18, 64], [17, 44], [34, 36]),
  star: from([50, 26], [60, 54], [89, 54], [66, 71], [75, 99], [50, 82], [25, 99], [34, 71], [11, 54], [40, 54]),
  moon: from([60, 28], [38, 38], [26, 57], [27, 78], [41, 97], [63, 104], [81, 94], [62, 85], [51, 68], [50, 47]),
};

const ID = /^(\d{4}-\d{2}-\d{2})_(.+)$/;
/** Whatever is saved, only what can be drawn. */
function tidy(id, d) {
  const [, day, by] = id.match(ID) || [];
  const points = Array.isArray(d.points) ? d.points.filter((p) => Number.isInteger(p) && p >= 0 && p < COLS * ROWS).slice(0, MAX) : [];
  return { id, day, by, points, closed: d.closed === true, text: String(d.text || "").slice(0, MAX_TEXT) };
}
const ref = (day, uid) => doc(db, "shapes", `${day}_${uid}`);

/** Can shapes still be made and joined? Only while it's shut. */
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
const found = new Map(); // id → shape

export const early = { on: false }; // tonight's was refused just after midnight: ask again in a moment
/** The other's that have opened, oldest first. A night that had none is asked for once, never again. */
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
  return got.filter((s) => s && s.points.length >= MIN);
}

/* Joined, or shown once by itself: kept on this phone, and joined ones also in the database, so the
   app on the Home Screen knows what was done in Safari. */
const list = (k) => store.get(`${k}:${S.user.uid}`, []);
const add = (k, id) => store.set(`${k}:${S.user.uid}`, [...new Set([...list(k), id])]);
export const isJoined = (s) => list("shapes-joined").includes(s.id);
export const wasShown = (s) => list("shapes-shown").includes(s.id);
export const markShown = (s) => add("shapes-shown", s.id);
export const progress = (s) => store.get("shape-at", {})[s.id] || 0;
export const keepProgress = (s, n) => store.set("shape-at", { ...store.get("shape-at", {}), [s.id]: n });

export async function loadJoined() {
  try {
    const snap = await getDoc(doc(db, "joined", S.user.uid));
    for (const id of (snap.exists() && snap.data().ids) || []) add("shapes-joined", id);
  } catch (e) {
    if (!isDenied(e)) console.warn("joined", e);
  }
}
export function markJoined(s) {
  add("shapes-joined", s.id);
  add("shapes-shown", s.id);
  setDoc(doc(db, "joined", S.user.uid), { ids: list("shapes-joined").slice(-60) }).catch((e) => console.warn("joined", e));
}

/* ---------------- my own ---------------- */

export async function mine() {
  const q = query(collection(db, "shapes"), where("by", "==", S.user.uid));
  const snap = await getDocsFromServer(q).catch(() => getDocs(q));
  return snap.docs.map((d) => tidy(d.id, d.data())).sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** One per night: "taken" when there's already one from another device. Never sent late. */
export const save = ({ day, points, closed, text }, was) =>
  runTransaction(db, async (tx) => {
    const r = ref(day, S.user.uid);
    if (day !== was && (await tx.get(r)).exists()) return "taken";
    if (was && day !== was) tx.delete(ref(was, S.user.uid));
    tx.set(r, { by: S.user.uid, day, points, closed, text, unlockAt: ts(midnightOf(day)) });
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
    .filter((s) => s.points.length >= MIN)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/* Small, each in a spot of its own, the same on both phones: no new ones come, so nothing moves. */
const SPOTS = [7, 1, 11, 3, 9, 5, 13, 0, 8, 2, 12, 4, 10, 6, 14];
export function hangAt(s, n) {
  const spot = SPOTS[n % SPOTS.length];
  const r = rng("shape:" + s.id);
  const p = s.points.map(at);
  const [x0, x1] = [Math.min(...p.map((a) => a.x)), Math.max(...p.map((a) => a.x))];
  const [y0, y1] = [Math.min(...p.map((a) => a.y)), Math.max(...p.map((a) => a.y))];
  const k = Math.min(20 / Math.max(x1 - x0, 1), 17 / Math.max(y1 - y0, 1), 0.4);
  const cx = 18 + (spot % 3) * 32 + (r() - 0.5) * 7;
  const cy = 17 + Math.floor(spot / 3) * 26 + (r() - 0.5) * 6;
  return p.map((a) => ({ x: cx + (a.x - (x0 + x1) / 2) * k, y: cy + (a.y - (y0 + y1) / 2) * k }));
}
export const pathOf = (pts, closed) => pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join("") + (closed ? "Z" : "");

/* Words that aren't sent yet. They're saved on this phone as they're typed, for each person apart:
   letters one by one (so two open pages can't write over each other), and small boxes by their name.
   Signing out asks what should happen to them; `forgetPrivate()` in ui.js takes them away. */
import { S } from "./state.js";

const LETTER = "b2b:unsent:";
const BOX = "b2b:words:";
const mine = (kind) => `${kind}${S.user.uid}:`;

const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
/** True only when it's really on the phone: a full one says no. */
const write = (key, v) => {
  try {
    v === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
};
const keys = (start) => {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i).startsWith(start)) out.push(localStorage.key(i));
  } catch {}
  return out;
};

/* ---------------- letters ---------------- */

const empty = (d) => !(d.title || "").trim() && !(d.text || "").trim() && !d.song;
export const words = (d) => (d.title || "").trim() + "\n" + (d.text || "").trim();

/** Newest first. One that turned out to have arrived after all (the answer got lost) goes away here. */
export function drafts() {
  const list = keys(mine(LETTER)).map(read).filter((d) => d && d.id && !empty(d));
  return list
    .filter((d) => {
      const arrived = d.sent && d.sent.words === words(d) && S.letters.some((l) => l.id === d.sent.id);
      if (arrived) dropDraft(d.id);
      return !arrived;
    })
    .sort((a, b) => (b.at || 0) - (a.at || 0));
}
export const saveDraft = (d) => write(mine(LETTER) + d.id, empty(d) ? null : { ...d, at: Date.now() });
export const dropDraft = (id) => write(mine(LETTER) + id, null);
export const draftOf = (id) => read(mine(LETTER) + id);

/** Until v28 there was one draft, and it didn't say whose. It goes to whoever is signed in. */
export function adoptOldDraft(newId) {
  const old = read("b2b:draft") || {};
  const d = { id: newId(), title: old.title || "", text: old.text || "", song: read("b2b:draft-song"), sent: read("b2b:draft-id") };
  if (!empty(d) && !saveDraft(d)) return; // no room: the old one stays where it is
  for (const k of ["draft", "draft-song", "draft-id"]) write("b2b:" + k, null);
}

/* ---------------- small boxes: a line, a suggestion ---------------- */

/** What's typed in `el` is there again next time, until `clear()`. `when()` false: not now. */
export function keepWords(el, name, when = () => true) {
  const key = mine(BOX) + name;
  const was = read(key);
  if (typeof was === "string" && !el.value) el.value = was;
  el.addEventListener("input", () => when() && write(key, el.value.trim() ? el.value : null));
  return { clear: () => write(key, null), text: () => read(key) || "" };
}

/** A Meanwhile page, until it's really saved. `base` is what was saved when these words were written,
    `tried` what was sent last (the answer may have got lost). `other`: words the page asks about,
    kept apart so typing on can't write over them. */
const OTHER = "other-page-";
export function keepPage(month, other = false) {
  const key = mine(BOX) + (other ? OTHER : "page-") + month;
  return { get: () => read(key), set: (text, base, tried = null) => write(key, { text, base, tried }), clear: () => write(key, null) };
}

/** Months whose pages have opened while some words were still only here. */
export const lateMonths = (now) =>
  [false, true]
    .flatMap((other) => keys(mine(BOX) + (other ? OTHER : "page-")).map((k) => ({ month: k.slice(-7), other })))
    .filter((x) => x.month < now)
    .sort((a, b) => b.month.localeCompare(a.month));

/** Is there anything of mine that would be lost? */
export const unsent = () => ({ letters: drafts().length, more: keys(mine(BOX)).length });

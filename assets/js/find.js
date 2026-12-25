/* Finding an old letter by its title or its words. The words are read only from letters this person
   wrote or has opened; a sealed one is found by the title on its envelope, which is on the list anyway.
   What was read stays in memory until the page closes, and is never stored. */
import { db, doc, getDoc, getDocFromCache } from "./fb.js";
import { S, toDate } from "./state.js";

/* Capitals, accents, Arabic vowel marks and the ways to write an alef don't matter.
   `at` leads back to the place in the real text. */
const SAME = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "’": "'", "‘": "'" };
export function plain(s) {
  let t = "";
  const at = [];
  let i = 0;
  for (const ch of String(s || "")) {
    const p = (SAME[ch] || ch).normalize("NFD").replace(/[\p{M}\u0640]/gu, "").toLowerCase();
    for (let k = 0; k < p.length; k++) at.push(i);
    t += p;
    i += ch.length;
  }
  at.push(i);
  return { t, at };
}

let read = new Map(); // letter id → its words, ready to look through
let whose = "";
async function wordsOf(l, into) {
  const ref = doc(db, "letters", l.id, "body", "content");
  const snap = await getDocFromCache(ref).catch(() => null);
  const got = snap && snap.exists() ? snap : await getDoc(ref);
  const text = (got.exists() && got.data().text) || "";
  into.set(l.id, { text, ...plain(text) });
}
const mayLook = (l) => l.from === S.user.uid || !!l.openedAt;

/** Reads what isn't read yet, a few at a time. Says how many couldn't be. */
export async function readAll() {
  if (whose !== S.user.uid) read = new Map();
  whose = S.user.uid;
  const mine = read;
  const todo = S.letters.filter((l) => mayLook(l) && !mine.has(l.id));
  let missed = 0;
  for (let i = 0; i < todo.length && read === mine && S.user; i += 8)
    await Promise.all(todo.slice(i, i + 8).map((l) => wordsOf(l, mine).catch(() => missed++)));
  return missed;
}

/** Newest first: [{ letter, bit }], where `bit` is [before, found, after] from its words, or null. */
export function look(q) {
  const parts = plain(q).t.split(/\s+/).filter(Boolean);
  if (!parts.length) return [];
  const when = (l) => (toDate(l.createdAt) || new Date()).getTime();
  return S.letters
    .map((letter) => {
      const title = plain(letter.title || "a letter").t;
      const body = whose === S.user.uid && mayLook(letter) ? read.get(letter.id) : null;
      if (!parts.every((p) => title.includes(p) || (body && body.t.includes(p)))) return null;
      const p = body && (parts.find((x) => !title.includes(x)) || parts.find((x) => body.t.includes(x)));
      return { letter, bit: p && body.t.includes(p) ? around(body, body.t.indexOf(p), p.length) : null };
    })
    .filter(Boolean)
    .sort((a, b) => when(b.letter) - when(a.letter));
}

function around({ text, at }, i, n) {
  const from = at[i];
  const to = at[i + n];
  let a = Math.max(0, from - 24);
  if (a) a = Math.min(from, text.indexOf(" ", a) + 1 || from);
  let b = Math.min(text.length, to + 50);
  if (b < text.length) b = Math.max(to, text.lastIndexOf(" ", b));
  return [(a ? "…" : "") + text.slice(a, from), text.slice(from, to), text.slice(to, b) + (b < text.length ? "…" : "")];
}

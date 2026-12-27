/* Which of his own songs are open for her: the ones to pick from (shelf.js), on a day that has come (set,
   or the list's turn), or in a letter she opened. Nothing else is ever asked for, and what is refused or
   gone is passed over. */
import { S, launchAt, readOpened } from "./state.js";
import { store, isDenied } from "./ui.js";
import { db, doc, getDoc } from "./fb.js";
import { dayKey, addDays, midnightOf } from "./time.js";
import { isRec, recId, setSongsOn, listSongOn } from "./daily.js";
import { songDoc } from "./recordings.js";

/* Of one day: what he set, or else the list's song. */
const idsOn = (day) => (setSongsOn(day).length ? setSongsOn(day) : [listSongOn(day)]).map((s) => s && s.rec).filter(Boolean);

/** By their day, today included. */
export function idsByDay() {
  const today = dayKey();
  const daily = (S.settings && S.settings.dailySongs) || {};
  const ids = new Set();
  for (const day of Object.keys(daily.dates || {})) if (day <= today) for (const id of idsOn(day)) ids.add(id);
  for (const [key, day] of Object.entries(daily.seen || {})) if (isRec(key) && day <= today) ids.add(recId(key));
  for (let day = dayKey(launchAt()), n = 0; day <= today && n < 1500; day = addDays(day, 1), n++) for (const id of idsOn(day)) ids.add(id);
  return ids;
}

/* The song of a letter is in its text, so each letter is read once on this device and then remembered. */
const NAME = "letter-songs"; // letter id → song id, or ""
async function idsByLetter() {
  const known = store.get(NAME, {});
  const mine = S.letters.filter((l) => l.to === S.p.uid && l.openedAt);
  for (let i = 0; i < mine.length; i += 12)
    await Promise.all(
      mine.slice(i, i + 12).map(async (l) => {
        if (typeof known[l.id] === "string") return;
        try {
          const snap = await getDoc(doc(db, "letters", l.id, "body", "content"));
          if (snap.exists()) known[l.id] = (snap.data().song && snap.data().song.rec) || "";
        } catch {}
      }),
    );
  store.set(NAME, known);
  return mine.map((l) => known[l.id]).filter(Boolean);
}

let asked = new Map(); // id → what the database said, once a day
let askedOn = "";
export function forgetOpened() {
  asked = new Map();
}

/** The songs themselves (only for her). */
export async function openedSongs() {
  const user = S.user;
  if (askedOn !== dayKey()) forgetOpened();
  askedOn = dayKey();
  const all = asked;
  const now = new Set(idsOn(dayKey()));
  const shelf = (S.settings && S.settings.songShelf) || [];
  const ids = [...new Set([...shelf, ...idsByDay(), ...(await idsByLetter())])];
  await Promise.all(
    ids
      .filter((id) => !all.has(id))
      .map(async (id) => {
        all.set(id, undefined);
        try {
          all.set(id, await songDoc(id, now.has(id) ? readOpened : getDoc));
        } catch (e) {
          // Refused: locked or gone, she can't tell which. No connection: ask again next time.
          // Just after midnight a fast clock asks too early: then again too.
          if (isDenied(e) && Date.now() - midnightOf(dayKey()) > 15 * 6e4) all.set(id, null);
          else all.delete(id);
        }
      }),
  );
  return S.user === user ? ids.map((id) => all.get(id)).filter(Boolean).sort((a, b) => ms(b) - ms(a)) : [];
}
const ms = (r) => (r.createdAt ? r.createdAt.toMillis() : 0);

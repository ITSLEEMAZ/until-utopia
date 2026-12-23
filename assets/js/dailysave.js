/* Saving a change to the daily songs, and with it when each recording opens (only Maz).
   One transaction for both, so a recording is never announced without its lock, or left
   open after its turn was taken away. Its `uses` in recordingNotes get:
     day_<date>  a date it was set for
     list        the first day it comes up by itself; once that day has come, it stays */
import { S } from "./state.js";
import { db, doc, runTransaction, Timestamp } from "./fb.js";
import { dayKey, midnightOf } from "./time.js";
import { withoutRec, recDays, recsIn, picksOf } from "./daily.js";
import { readUses, writeUses, dayUse, LIST_USE } from "./recordings.js";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ms = (t) => (t && t.toMillis ? t.toMillis() : NaN);

/** What a recording's uses should become: { add, remove }, or null when nothing changes. */
export function usesFor(id, uses, daily, days, today = dayKey()) {
  const add = {};
  const remove = [];
  const want = {};
  for (const [day, v] of Object.entries(daily.dates || {})) if (day >= today && picksOf(v).some((s) => s.rec === id)) want[dayUse(day)] = midnightOf(day);
  for (const k of Object.keys(uses)) if (k.startsWith(dayUse("")) && k >= dayUse(today) && !want[k]) remove.push(k);
  const came = ms(uses[LIST_USE]) <= Date.now();
  if (!came && days[id]) want[LIST_USE] = midnightOf(days[id]);
  else if (!came && uses[LIST_USE]) remove.push(LIST_USE);
  for (const [k, when] of Object.entries(want)) if (ms(uses[k]) !== when.getTime()) add[k] = Timestamp.fromDate(when);
  return remove.length || Object.keys(add).length ? { add, remove } : null;
}

/** Reads the newest copy, changes it, writes only this one field. Needs a connection.
    `drop`: a recording being deleted; `first(tx)` reads and `last(tx, got)` writes go along. */
export function saveDaily(change, { drop = "", first = null, last = null } = {}) {
  const ref = doc(db, "settings", "main");
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const got = first && (await first(tx));
    const old = (snap.exists() && snap.data().dailySongs) || {};
    let next = change(old);
    if (drop) next = withoutRec(next, drop);
    const ids = [...new Set([...recsIn(old), ...recsIn(next)])].filter((id) => id !== drop);
    const uses = new Map(await Promise.all(ids.map(async (id) => [id, await readUses(tx, id)])));
    // Deleted some other way: it can't take a turn.
    for (const id of ids)
      if (!uses.get(id)) {
        const days = (d) => Object.values(d.dates || {}).filter((v) => picksOf(v).some((s) => s.rec === id)).length;
        if (days(next) > days(old)) throw new Error("recording gone");
        next = withoutRec(next, id);
      }
    const days = recDays(next);
    if (!same(old, next)) tx.set(ref, { dailySongs: next }, { mergeFields: ["dailySongs"] });
    for (const id of ids) {
      const has = uses.get(id);
      const todo = has && usesFor(id, has, next, days);
      if (todo) writeUses(tx, id, has, todo);
    }
    if (last) last(tx, got);
    return next;
  }).then((next) => {
    // Shown at once; the live copy says the same a moment later.
    if (S.settings) S.settings = { ...S.settings, dailySongs: next };
    return next;
  });
}

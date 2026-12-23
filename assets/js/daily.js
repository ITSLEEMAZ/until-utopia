/* Which song comes up by itself on a day. Kept in settings/main as `dailySongs`:
     order    what's on, in playing order: playlist ids, and recordings as "rec:<id>"
     start    the day order[0] plays ("YYYY-MM-DD")
     before   { order, start } in force until `start`, so a change waits for tomorrow
     dates    { day: song } set by hand; a recording is only { rec: id }, so nothing names it early.
              More than one: the first is there as always, the others are in its `more`
     seen     { id: day } when a song last came up, so a new order can keep its distance
     removed  playlist ids Maz took out of the pickers and the order
     addedBy  { key: "N" | "M" | "B" (both) } only where it isn't what it was to begin with
   Everything follows from the day and this data, so both phones agree, offline too.
   A recording that can't be read gives way to a playlist song that also follows from the day. */
import { S } from "./state.js";
import { PLAYLIST, UNIQUE, toSong } from "./playlist.js";
import { addDays, dayKey } from "./time.js";
import { rng } from "./ui.js";
import { recSong } from "./recordings.js";
import { recKey, isRec, recId, pickKey, picksOf, toSaved, herPicks } from "./picks.js";

const byId = new Map(UNIQUE.map((s) => [s.id, s]));

export { recKey, isRec, recId, picksOf };

/* ---------------- who added a song ---------------- */

const byWhom = new Map();
for (const s of PLAYLIST) byWhom.set(s.id, byWhom.has(s.id) && byWhom.get(s.id) !== s.by ? "B" : s.by);
const firstAdder = (key) => (isRec(key) ? "M" : byWhom.get(key));

/** "N", "M" or "B" (both). It never has a say in which song comes up. */
export function adderOf(key, daily = saved()) {
  const v = daily.addedBy && daily.addedBy[key];
  return ["N", "M", "B"].includes(v) ? v : firstAdder(key);
}

/** The same data with some songs added by someone else. */
export function withAdder(daily, keys, who) {
  const addedBy = { ...(daily.addedBy || {}) };
  for (const key of keys) {
    if (!firstAdder(key)) continue;
    if (firstAdder(key) === who) delete addedBy[key];
    else addedBy[key] = who;
  }
  const { addedBy: was, ...next } = daily;
  return Object.keys(addedBy).length ? { ...next, addedBy } : next;
}

/* Until Maz saves a list: every song, in one fixed shuffle. */
export const BUILT_IN = (() => {
  const order = UNIQUE.map((s) => s.id);
  const r = rng("b2b-daily");
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { order, start: "2026-12-23" };
})();

const daysFrom = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const place = (list, day) => ((daysFrom(list.start, day) % list.order.length) + list.order.length) % list.order.length;
const at = (list, day) => list.order[place(list, day)];

/* An order always has a playlist song in it, to fall back on. */
const usable = (v) => {
  if (!v || !v.start || !Array.isArray(v.order)) return null;
  const order = v.order.filter((id) => byId.has(id) || isRec(id));
  return order.some((id) => byId.has(id)) ? { order, start: v.start } : null;
};

/** The order in force on a day. */
export function orderOn(day, daily) {
  const now = usable(daily);
  if (now && day >= now.start) return now;
  return (now && usable(daily.before)) || BUILT_IN;
}

/* Instead of a recording that can't be read: the playlist song half a round away,
   as far as possible from its own turn. */
function insteadOf(list, i) {
  const n = list.order.length;
  for (let k = 0; k < n; k++) {
    const id = list.order[(i + (n >> 1) + k) % n];
    if (byId.has(id)) return id;
  }
}

const saved = () => (S.settings && S.settings.dailySongs) || {};
const song = (key) => (isRec(key) ? { rec: recId(key) } : toSong(byId.get(key)));

/* ---------------- the songs someone picked for a day ---------------- */

/** What Maz set for a day. */
export const setSongsOn = (day, daily = saved()) => picksOf(daily.dates && daily.dates[day]);

/** The list's song: a playlist song, or { rec: id }. */
export const listSongOn = (day, daily = saved()) => song(at(orderOn(day, daily), day));
/** The playlist song for a day whose recording can't be read. */
export function fallbackOn(day, daily = saved()) {
  const list = orderOn(day, daily);
  return song(insteadOf(list, place(list, day)));
}

/** Today's songs, in the order this person hears them: the other's first, then their own.
    [{ song, by: ["M", "N"], who picked it; [] = the list }], or null while a recording is being looked up. */
export function todaysQueue() {
  const day = dayKey();
  const hers = S.today === day ? herPicks(S.songOfDay) : [];
  const his = setSongsOn(day).map((s) => (s.rec ? recSong(s.rec) : s));
  if (his.includes(undefined)) return null;
  const maz = his.filter(Boolean).map((song) => ({ song, by: ["M"] }));
  const nena = hers.map((song) => ({ song, by: ["N"] }));
  const [queue, after] = S.p.isNena ? [maz, nena] : [nena, maz];
  for (const q of after) {
    // The same song from both is one song.
    const twin = queue.find((x) => pickKey(x.song) === pickKey(q.song));
    if (twin) twin.by = ["M", "N"];
    else queue.push(q);
  }
  if (queue.length) return queue;
  let own = listSongOn(day);
  if (own.rec) own = recSong(own.rec);
  if (own === undefined) return null;
  return [{ song: own || fallbackOn(day), by: [] }];
}

/* ---------------- changing it (Maz) ---------------- */

/** What's on from tomorrow. */
export const onIds = (daily = saved()) => new Set(orderOn(addDays(dayKey(), 1), daily).order);
/** Playlist songs he took out. */
export const removedIds = (daily = saved()) => new Set((daily.removed || []).filter((id) => byId.has(id)));

const playlistOnly = (order) => order.filter((id) => byId.has(id));

/** When each song last came up, today included. */
function seenBy(daily, today) {
  const base = orderOn(today, daily);
  const seen = { ...(daily.seen || {}) };
  for (let i = Math.min(daysFrom(base.start, today), base.order.length - 1); i >= 0; i--) {
    const day = addDays(today, -i);
    seen[at(base, day)] = day;
  }
  return seen;
}

/** The same data with some songs switched ({ id: true|false }), in force from tomorrow.
    What's on already keeps its order. One that comes back waits for everything that has
    waited longer; ones that never came up are spread over the whole round. */
export function withSwitches(daily, switches, today = dayKey()) {
  const tomorrow = addDays(today, 1);
  const base = orderOn(today, daily);
  const next = orderOn(tomorrow, daily);
  const from = place(next, tomorrow);
  const gone = removedIds(daily);
  const order = [...next.order.slice(from), ...next.order.slice(0, from)].filter((id) => switches[id] !== false);
  const seen = seenBy(daily, today);
  const added = Object.keys(switches)
    .sort()
    .filter((id) => switches[id] && !order.includes(id) && !gone.has(id) && (byId.has(id) || isRec(id)));
  for (const id of added.filter((id) => seen[id]).sort((a, b) => (seen[a] < seen[b] ? -1 : 1))) {
    let i = order.length;
    while (i && seen[order[i - 1]] > seen[id]) i--;
    order.splice(i, 0, id);
  }
  const fresh = added.filter((id) => !seen[id]);
  const step = (order.length + fresh.length) / (fresh.length || 1);
  fresh.forEach((id, k) => order.splice(Math.floor((k + rng(id)()) * step), 0, id));
  if (!playlistOnly(order).length) throw new Error("none on");
  return { ...daily, order, start: tomorrow, before: base, seen };
}

/** The same data with songs set for a day (none takes them away). Past days are dropped. */
export function withDate(daily, day, songs, today = dayKey()) {
  const list = [songs].flat().filter(Boolean);
  const dates = Object.fromEntries(Object.entries({ ...(daily.dates || {}), [day]: list.length ? toSaved(list) : null }).filter(([k, v]) => v && k >= today));
  return { ...daily, dates };
}

/** The same data without some playlist songs: off from tomorrow, and out of the pickers. */
export function withRemoved(daily, ids, today = dayKey()) {
  const on = orderOn(addDays(today, 1), daily).order;
  const off = ids.filter((id) => on.includes(id));
  const next = off.length ? withSwitches(daily, Object.fromEntries(off.map((id) => [id, false])), today) : daily;
  return { ...next, removed: [...new Set([...(daily.removed || []), ...ids.filter((id) => byId.has(id))])] };
}
/** …and with one put back. It stays off. */
export const withBack = (daily, id) => ({ ...daily, removed: (daily.removed || []).filter((x) => x !== id) });

/** The same data after a recording is deleted: no dates, no turn from tomorrow on,
    and today's turn (if it was today's) goes to the song both would fall back to. */
export function withoutRec(daily, id, today = dayKey()) {
  const key = recKey(id);
  let next = daily;
  const has = (v) => picksOf(v).some((s) => s.rec === id);
  // The others of that day stay, in their order.
  if (Object.values(daily.dates || {}).some(has))
    next = { ...next, dates: Object.fromEntries(Object.entries(daily.dates).map(([day, v]) => [day, has(v) ? toSaved(picksOf(v).filter((s) => s.rec !== id)) : v]).filter(([, v]) => v)) };
  const base = orderOn(today, daily);
  if (orderOn(addDays(today, 1), daily).order.includes(key)) next = withSwitches(next, { [key]: false }, today);
  if (at(base, today) === key) {
    const order = [...base.order];
    order[place(base, today)] = insteadOf(base, place(base, today));
    next = { ...next, before: { order, start: base.start } };
  }
  if (next.seen && next.seen[key]) {
    const { [key]: was, ...seen } = next.seen;
    next = { ...next, seen };
  }
  return next.addedBy && next.addedBy[key] ? withAdder(next, [key], firstAdder(key)) : next;
}

/** The first day, from today on, that each recording in the order comes up by itself: { id: day }.
    A day with a song set by hand isn't one. */
export function recDays(daily, today = dayKey()) {
  const found = {};
  const tomorrow = addDays(today, 1);
  const now = at(orderOn(today, daily), today);
  if (isRec(now) && !setSongsOn(today, daily).length) found[recId(now)] = today;
  const list = orderOn(tomorrow, daily);
  const n = list.order.length;
  const first = place(list, tomorrow);
  for (let i = 0; i < n; i++) {
    const key = list.order[(first + i) % n];
    if (!isRec(key) || found[recId(key)]) continue;
    let day = addDays(tomorrow, i);
    while (setSongsOn(day, daily).length) day = addDays(day, n);
    found[recId(key)] = day;
  }
  return found;
}

/** The next day a song comes up by itself, or "" when it doesn't. */
export function nextTurn(key, daily = saved(), today = dayKey()) {
  const most = orderOn(addDays(today, 1), daily).order.length + Object.keys(daily.dates || {}).length * 2 + 1;
  for (let i = 0, day = today; i <= most; i++, day = addDays(day, 1)) if (at(orderOn(day, daily), day) === key && !setSongsOn(day, daily).length) return day;
  return "";
}

/** Every recording this data mentions. */
export function recsIn(daily) {
  const orders = [daily.order, daily.before && daily.before.order].flatMap((o) => (Array.isArray(o) ? o.filter(isRec).map(recId) : []));
  return [...new Set([...orders, ...Object.values(daily.dates || {}).flatMap(picksOf).map((s) => s.rec), ...Object.keys(daily.addedBy || {}).filter(isRec).map(recId)])].filter(Boolean);
}

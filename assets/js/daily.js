/* Which song comes up by itself on a day. Kept in settings/main as `dailySongs`:
     order   ids of the songs that are on, in playing order
     start   the day order[0] plays ("YYYY-MM-DD")
     before  { order, start } in force until `start`, so a change waits for tomorrow
     dates   { day: song } set by hand; a recording is only { rec: id }, so nothing names it early
     seen    { id: day } when a song last came up, so a new order can keep its distance
   Everything follows from the day and this data, so both phones agree, offline too. */
import { S } from "./state.js";
import { UNIQUE, toSong } from "./playlist.js";
import { addDays, dayKey } from "./time.js";
import { rng } from "./ui.js";
import { recSong } from "./recordings.js";

const byId = new Map(UNIQUE.map((s) => [s.id, s]));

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
const at = (list, day) => list.order[((daysFrom(list.start, day) % list.order.length) + list.order.length) % list.order.length];

const usable = (v) => {
  if (!v || !v.start || !Array.isArray(v.order)) return null;
  const order = v.order.filter((id) => byId.has(id));
  return order.length ? { order, start: v.start } : null;
};

/** The order in force on a day. */
export function orderOn(day, daily) {
  const now = usable(daily);
  if (now && day >= now.start) return now;
  return (now && usable(daily.before)) || BUILT_IN;
}

const saved = () => (S.settings && S.settings.dailySongs) || {};

export const setSongOn = (day, daily = saved()) => (daily.dates && daily.dates[day]) || null;
export const listSongOn = (day, daily = saved()) => toSong(byId.get(at(orderOn(day, daily), day)));

/** What plays on a day unless Nena picks: Maz's song for the date, then the list. */
export const songOn = (day, daily = saved()) => setSongOn(day, daily) || listSongOn(day, daily);

/** Today's songs, in the order this person hears them: the other's first, then their own.
    [{ song, by: "nena" | "maz" | "list" }], or null while a recording is being looked up. */
export function todaysQueue() {
  const day = dayKey();
  const hers = (S.today === day && S.songOfDay && S.songOfDay.song) || null;
  let his = setSongOn(day);
  if (his && his.rec) his = recSong(his.rec);
  if (his === undefined) return null;
  const queue = [];
  if (his) queue.push({ song: his, by: "maz" });
  // The same song from both is one song.
  if (hers && his && !his.rec && his.id === hers.id) queue.pop();
  if (hers) queue[S.p.isNena ? "push" : "unshift"]({ song: hers, by: "nena" });
  return queue.length ? queue : [{ song: listSongOn(day), by: "list" }];
}

/** Ids that are on from tomorrow. */
export const onIds = (daily = saved()) => new Set(orderOn(addDays(dayKey(), 1), daily).order);

/** The same data with some songs switched ({ id: true|false }), in force from tomorrow.
    Songs that haven't come up yet go first, then the longest ago, so none comes back early. */
export function withSwitches(daily, switches, today = dayKey()) {
  const tomorrow = addDays(today, 1);
  const base = orderOn(today, daily);
  const on = new Set(orderOn(tomorrow, daily).order);
  for (const [id, yes] of Object.entries(switches)) yes && byId.has(id) ? on.add(id) : on.delete(id);
  if (!on.size) throw new Error("none on");
  const seen = { ...(daily.seen || {}) };
  for (let i = Math.min(daysFrom(base.start, today), base.order.length - 1); i >= 0; i--) {
    const day = addDays(today, -i);
    seen[at(base, day)] = day;
  }
  const order = BUILT_IN.order.filter((id) => on.has(id)).sort((a, b) => ((seen[a] || "") < (seen[b] || "") ? -1 : (seen[a] || "") > (seen[b] || "") ? 1 : 0));
  return { ...daily, order, start: tomorrow, before: base, seen };
}

/** The same data with a song set for a day (null takes it away). Past days are dropped. */
export function withDate(daily, day, song, today = dayKey()) {
  const dates = Object.fromEntries(Object.entries({ ...(daily.dates || {}), [day]: song }).filter(([k, v]) => v && k >= today));
  return { ...daily, dates };
}

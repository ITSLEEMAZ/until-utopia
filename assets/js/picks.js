/* The songs one of them picked for a day, up to ten, and how they're kept.
     songOfDay/{day}                 { song, more: [songs], by, at }   Nena's; no songs: song is null
     settings/main dailySongs.dates  { day: { ...song, more: [songs] } }   Maz's; a recording is only { rec: id }
   The first one is where the only one used to be, so an older version of the app plays that. */

export const recKey = (id) => "rec:" + id;
export const isRec = (key) => typeof key === "string" && /^rec:./.test(key);
export const recId = (key) => key.slice(4);

export const MAX_PICKS = 10;
export const pickKey = (s) => (s.rec ? recKey(s.rec) : s.id);

/** Saved as the first song with the others in `more` → a list. What isn't a song, or comes twice, is left out. */
export function picksOf(v) {
  if (!v) return [];
  const { more, ...first } = v;
  const keys = new Set();
  return [first, ...(Array.isArray(more) ? more : [])].filter((s) => s && (s.rec || s.id) && !keys.has(pickKey(s)) && keys.add(pickKey(s))).slice(0, MAX_PICKS);
}
/** …and back, or null for none. A recording keeps only its id. */
export function toSaved(list) {
  const [first, ...more] = picksOf({ ...list[0], more: list.slice(1) }).map((s) => (s.rec ? { rec: s.rec } : { id: s.id, title: s.title, artist: s.artist || "", cover: s.cover || "" }));
  return first ? { ...first, ...(more.length ? { more } : {}) } : null;
}
/** What Nena picked: a songOfDay document → a list. */
export const herPicks = (d) => picksOf(d && d.song && { ...d.song, more: d.more });
/** Her list, ready to save. No songs at all is `song: null`. */
export function forSongOfDay(list) {
  const v = list.length ? toSaved(list) : null;
  if (!v) return { song: null };
  const { more, ...song } = v;
  return { song, ...(more ? { more } : {}) };
}

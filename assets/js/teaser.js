/* Side B teaser: the tracklist titles (no contents) and one hint a week
   until her birthday. Docs: teaser/tracklist, teaser/hint-YYYY-MM-DD.
   Each has unlockAt; the rules hide a hint from her until then. */
import { db, doc } from "./fb.js";
import { SIDE_C_START } from "./config.js";
import { dayKey, addDays } from "./time.js";
import { birthdayAt, readOpened } from "./state.js";

/** Hint days: every 7 days from Jan 1, before her birthday (max 8). */
export function hintDays(bday = birthdayAt()) {
  const end = bday ? dayKey(bday) : addDays(SIDE_C_START, 7 * 7 + 1);
  const days = [];
  for (let k = SIDE_C_START; k < end && days.length < 8; k = addDays(k, 7)) days.push(k);
  return days;
}

export async function loadTeaser() {
  const today = dayKey();
  const days = hintDays();
  const past = days.filter((d) => d <= today);
  const next = days.find((d) => d > today) || null;
  const [list, ...hints] = await Promise.all([
    readOpened(doc(db, "teaser", "tracklist"))
      .then((s) => (s.exists() ? s.data() : null))
      .catch(() => null),
    ...past.map((d) =>
      readOpened(doc(db, "teaser", "hint-" + d))
        .then((s) => (s.exists() ? { day: d, text: s.data().text } : null))
        .catch(() => null),
    ),
  ]);
  return {
    titles: (list && list.titles) || [],
    hiddenTrack: !!(list && list.hiddenTrack),
    hints: hints.filter(Boolean).reverse(), // newest first
    next,
  };
}

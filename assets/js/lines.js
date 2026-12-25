/* Saving Maz's lines and hints: a document per day, opening at that midnight.
   It saves now or says no: nothing waits on the phone to go later. And nothing newer is replaced
   unseen: what each day held when he looked goes along, and a difference stops the save. */
import { ts } from "./state.js";
import { midnightOf } from "./time.js";
import { db, doc, runTransaction } from "./fb.js";

const PATIENCE = 20000;
const MOST = 200; // days in one go: all of them or none

/** One line of text: what a day can hold. */
export const tidy = (text) => String(text || "").replace(/\s+/g, " ").trim();

/** `changes` and `seen`: Map(day → text, "" for none). Throws "offline", "no answer",
    or an error whose `changed` is a Map of the days that hold something else by now. */
export async function saveDays(changes, seen, at = (day) => doc(db, "lines", day)) {
  if (!navigator.onLine) throw new Error("offline");
  const all = [...changes];
  if (all.length > MOST) throw new Error("too many");
  const saving = runTransaction(db, async (tx) => {
    const there = await Promise.all(all.map(([day]) => tx.get(at(day))));
    const changed = new Map();
    all.forEach(([day], i) => {
      const now = there[i].exists() ? there[i].data().text || "" : "";
      if (now !== (seen.get(day) || "")) changed.set(day, now);
    });
    if (changed.size) throw Object.assign(new Error("changed"), { changed });
    all.forEach(([day, text], i) => {
      if (text) tx.set(at(day), { text, unlockAt: ts(midnightOf(day)) });
      else if (there[i].exists()) tx.delete(at(day));
    });
  });
  saving.catch(() => {});
  await Promise.race([saving, new Promise((_, no) => setTimeout(() => no(new Error("no answer")), PATIENCE))]);
}
export const hintAt = (day) => doc(db, "teaser", "hint-" + day);

/** What to say when it didn't work. */
export const whyNot = (e) =>
  e.message === "offline" ? "No connection right now. Nothing was saved." : e.message === "no answer" ? "There was no answer, so this may not be saved. Look again in a moment." : "Didn't save. Try again.";

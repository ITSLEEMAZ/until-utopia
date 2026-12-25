/* Saving a Meanwhile page without writing over words from another phone or computer, and sending the
   ones that waited for a connection. The words stay on this phone (drafts.js) until the page has them. */
import { S, ts } from "./state.js";
import { isDenied } from "./ui.js";
import { nextMonthStart, monthKey } from "./time.js";
import { keepPage } from "./drafts.js";
import { pageSaved } from "./push.js";
import { db, doc, runTransaction, serverTimestamp } from "./fb.js";

/** What to do with `mine` when the page says `there` (null: no page yet). `known`: what this phone has
    seen on the page or sent to it, so replacing that loses nothing. */
export function settle(mine, there, known) {
  if (mine === there) return "same";
  if (there === null || !there.trim() || known.has(there) || mine.includes(there.trim())) return "mine";
  if (there.includes(mine.trim())) return "theirs"; // everything of mine is on it already
  return "both";
}

/** Saves the page, or says why not: { how: "same" | "mine" | "theirs" | "both", there }.
    `old()` true: newer words are on their way, so these aren't saved any more. */
export async function savePage(month, text, known, old = () => false) {
  const uid = S.user.uid;
  const reveal = nextMonthStart(month);
  const ref = doc(db, "meanwhile", `${month}_${uid}`);
  const answer = await runTransaction(db, async (tx) => {
    let there = null;
    try {
      const snap = await tx.get(ref);
      if (snap.exists()) there = snap.data().text || "";
    } catch (e) {
      if (!isDenied(e)) throw e; // my own page is only refused when there isn't one yet
    }
    if (old()) throw new Error("newer words are on their way");
    const how = settle(text, there, known);
    if (how === "mine") tx.set(ref, { author: uid, month, text, revealAt: ts(reveal), updatedAt: serverTimestamp() });
    return { how, there };
  });
  if (answer.how === "mine" || answer.how === "same") pageSaved(month, text, reveal);
  return answer;
}

let open = false; // Meanwhile is on screen, and sees to its page itself
export const pageOpen = (is) => (open = is);

/** Words that waited: sent when the site opens and when the connection is back. If the page has other
    words by now, they stay on the phone, and Meanwhile asks. */
export async function sendPage() {
  if (open || !S.user || !navigator.onLine) return;
  const month = monthKey();
  const kept = keepPage(month);
  const was = kept.get();
  if (!was) return;
  try {
    const { how } = await savePage(month, was.text, new Set([was.base, was.tried]), () => open);
    const now = kept.get();
    if (how !== "both" && now && now.text === was.text) kept.clear();
  } catch (e) {
    console.warn("page", e);
  }
}
addEventListener("online", sendPage);

/* Two lights at the door: in the last hour before it opens, one small light for
   each of them who is on the countdown. It says nothing about who is missing.
   Everything here fails quietly: the opening never waits for it. */
import { S, launchAt, serverNow, takeClock } from "./state.js";
import { isDenied } from "./ui.js";
import { db, doc, collection, setDoc, getDocFromServer, onSnapshot, serverTimestamp } from "./fb.js";

const HOUR = 36e5;
const BEAT = 30000; // how often I say I'm here
const GONE = 90000; // how long a light stays after the last word

/** Is it the last hour? */
export const doorHour = (now = serverNow()) => {
  const left = launchAt() - now;
  return left > 0 && left <= HOUR;
};

/** What time is it really? Leaves a word at the door and reads when the server got it. True once it's known. */
export async function askClock() {
  if (!navigator.onLine) return false;
  const ref = doc(db, "door", S.user.uid);
  const slow = new Promise((_, no) => setTimeout(() => no(new Error("no answer")), 8000));
  try {
    await Promise.race([setDoc(ref, { at: serverTimestamp() }), slow]);
    const here = Date.now();
    const snap = await Promise.race([getDocFromServer(ref), slow]);
    const at = snap.data() && snap.data().at;
    if (!at) return false; // the light at the door is writing there at this moment
    takeClock(at.toMillis() - here);
    return true;
  } catch (e) {
    console.warn("clock", e);
    if (!isDenied(e)) return false;
    // It answered, but won't say. Never a reason to keep her out: this phone's clock has to do.
    takeClock(0);
    return true;
  }
}

/** Light the door. onLights(1 or 2). Returns a stop function. */
export function openDoor(onLights) {
  const mine = S.user.uid;
  const theirs = S.p.otherUid;
  let stopped = false;
  let writing = false;
  let myAt = 0; // my last word, in server time
  let skew = null; // server clock minus this phone's clock, once a word of mine came back
  let sent = false;
  let theirAt = 0;
  let shown = 0;

  const paint = () => {
    if (stopped) return;
    const n = skew !== null && theirAt && Date.now() + skew - theirAt < GONE ? 2 : 1;
    if (n !== shown) onLights((shown = n));
  };

  const beat = () => {
    paint();
    // One write at a time, so nothing piles up while the connection is out.
    if (stopped || writing || document.visibilityState !== "visible" || !navigator.onLine) return;
    writing = true;
    setDoc(doc(db, "door", mine), { at: serverTimestamp() })
      .catch(() => {})
      .finally(() => (writing = false));
  };

  let off = () => {};
  try {
    off = onSnapshot(
      collection(db, "door"),
      (snap) => {
        for (const d of snap.docs) {
          const waiting = d.metadata.hasPendingWrites;
          const at = d.data({ serverTimestamps: "previous" }).at;
          const ms = at && at.toMillis ? at.toMillis() : 0;
          if (d.id === theirs) theirAt = ms;
          if (d.id !== mine) continue;
          // A new word of mine just came back from the server: compare the two clocks.
          if (!waiting && sent && ms > myAt) takeClock((skew = ms - Date.now()));
          if (waiting) sent = true;
          myAt = Math.max(myAt, ms);
        }
        paint();
      },
      () => {},
    );
  } catch {}
  beat();
  const beats = setInterval(beat, BEAT);
  const paints = setInterval(paint, 5000);
  document.addEventListener("visibilitychange", beat);

  return () => {
    stopped = true;
    clearInterval(beats);
    clearInterval(paints);
    document.removeEventListener("visibilitychange", beat);
    off();
  };
}

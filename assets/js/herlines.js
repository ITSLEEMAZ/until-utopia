/* Lines from Nena to Maz: herLines/{YYYY-MM-DD}, each opening at that midnight.
   She can list her own. He can only ask for one day by id, and the rules answer
   "no line" and "not yet" in the same way, so he never learns that one is waiting. */
import { S, onChange, ts, launchAt } from "./state.js";
import { $, $$, esc, openSheet, ask, toast, isDenied } from "./ui.js";
import { keepWords } from "./drafts.js";
import { dayKey, addDays, midnightOf, fmtKey } from "./time.js";
import { db, doc, collection, getDocs, getDocsFromServer, query, where, orderBy, documentId, runTransaction } from "./fb.js";

const MAX = 140;
const ref = (day) => doc(db, "herLines", day);
async function mine(...conditions) {
  const q = query(collection(db, "herLines"), ...conditions, orderBy(documentId()));
  // From the server when there is one: the saved copy can still hold a line she removed.
  const snap = await getDocsFromServer(q).catch(() => getDocs(q));
  return snap.docs.map((d) => ({ day: d.id, text: d.data().text }));
}

/** Her opened lines, for the history in Records (Nena only). */
export const herOpened = (from, to) => mine(where(documentId(), ">=", from), where(documentId(), "<=", to));

/** The ones that haven't opened for him yet. */
export const linesWaiting = () => mine(where(documentId(), ">", dayKey()));

// Tomorrow, or the launch day while the countdown is still running.
const firstDay = () => {
  const next = addDays(dayKey(), 1);
  const launch = dayKey(launchAt());
  return Date.now() < launchAt() && launch > next ? launch : next;
};

const nextFree = (waiting) => {
  const taken = new Set(waiting.map((w) => w.day));
  let d = firstDay();
  while (taken.has(d)) d = addDays(d, 1);
  return d;
};

const opens = (day) => (day === addDays(dayKey(), 1) ? `tonight at midnight (${fmtKey(day)})` : `at midnight on ${fmtKey(day)}`);

/** Save on the first free midnight. Transactions need a connection, so nothing is sent late. */
async function leave(text, from) {
  let day = from;
  let refused = 0;
  for (let i = 0; i < 40; i++, day = addDays(day, 1)) {
    try {
      const free = await runTransaction(db, async (tx) => {
        if ((await tx.get(ref(day))).exists()) return false;
        tx.set(ref(day), { text, by: S.user.uid, unlockAt: ts(midnightOf(day)) });
        return true;
      });
      if (free) return day;
    } catch (e) {
      // Midnight just passed, or this phone's clock runs slow: take the next one.
      if (!isDenied(e) || ++refused > 1) throw e;
    }
  }
  throw new Error("no free day");
}

const change = (day, fn) =>
  runTransaction(db, async (tx) => {
    if ((await tx.get(ref(day))).exists()) fn(tx, ref(day));
  });

/** `changed` runs when the sheet closes. */
export function lineSheet(changed) {
  const who = S.p.other;
  let waiting = [];
  let editing = null;
  let busy = false;

  const s = openSheet(
    `<h3 class="sheet-title">A line for ${S.p.otherHtml}</h3>
     <form id="hl-form">
       <label class="field"><span class="sr-only">Your line</span><textarea id="hl-text" class="letter-input" rows="3" maxlength="${MAX}" placeholder="something small, for when he wakes up"></textarea></label>
       <p class="muted small" id="hl-when" aria-live="polite">…</p>
       <p class="form-msg" id="hl-msg" role="alert"></p>
       <button class="btn btn-primary btn-block" id="hl-save" type="submit" disabled>Leave it for ${S.p.otherHtml}</button>
       <button class="link small" id="hl-cancel" type="button" hidden>keep it as it was</button>
     </form>
     <div id="hl-list"></div>`,
    { label: `A line for ${who}`, onClose: () => (off(), typeof changed === "function" && changed()) },
  );
  const box = $("#hl-text", s.el);
  const msg = $("#hl-msg", s.el);
  const save = $("#hl-save", s.el);
  const kept = keepWords(box, "line", () => !editing); // a new one; changing an old one isn't kept

  const paint = () => {
    if (editing && !waiting.some((w) => w.day === editing)) {
      editing = null;
      box.value = kept.text();
    }
    $("#hl-when", s.el).textContent = `Opens for ${S.p.other} ${opens(editing || nextFree(waiting))}.`;
    save.textContent = editing ? "Save the change" : `Leave it for ${S.p.other}`;
    save.disabled = busy;
    $("#hl-cancel", s.el).hidden = !editing;
    $("#hl-list", s.el).innerHTML = waiting.length
      ? `<h4 class="section-title">Waiting</h4>${waiting
          .map(
            (w) => `<div class="past-line"><small>${esc(fmtKey(w.day))}</small>${esc(w.text)}
              <span class="line-actions"><button class="link small" data-edit="${w.day}">edit</button><button class="link small" data-remove="${w.day}">remove</button></span></div>`,
          )
          .join("")}`
      : "";
    $$("[data-edit]", s.el).forEach(
      (b) =>
        (b.onclick = () => {
          editing = b.dataset.edit;
          box.value = waiting.find((w) => w.day === editing).text;
          msg.textContent = "";
          paint();
          box.focus();
        }),
    );
    $$("[data-remove]", s.el).forEach(
      (b) =>
        (b.onclick = async () => {
          if (!(await ask("Remove this line?", { yes: "Remove" }))) return;
          await attempt(() => change(b.dataset.remove, (tx, r) => tx.delete(r)), "Removed", () => (waiting = waiting.filter((w) => w.day !== b.dataset.remove)));
        }),
    );
  };

  const load = async () => {
    try {
      waiting = await linesWaiting();
      paint();
    } catch (e) {
      console.warn("her lines", e);
      msg.textContent = "Couldn't load your lines. Close this and try again.";
    }
  };

  async function attempt(fn, done, apply) {
    if (busy) return;
    msg.textContent = "";
    if (!navigator.onLine) return void (msg.textContent = "No connection right now. Try again when you're back online.");
    busy = true;
    save.disabled = true;
    try {
      const r = await fn();
      toast(typeof done === "function" ? done(r) : done);
      apply(r);
      paint();
      return true;
    } catch (e) {
      console.warn("her lines", e);
      msg.textContent = isDenied(e) ? "That one has already opened." : "That didn't save. Try again.";
      load();
    } finally {
      busy = false;
      save.disabled = false;
    }
  }

  $("#hl-form", s.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = box.value.replace(/\s+/g, " ").trim();
    if (!text) return box.focus();
    const day = editing;
    const ok = day
      ? await attempt(() => change(day, (tx, r) => tx.update(r, { text })), "Changed", () => (waiting = waiting.map((w) => (w.day === day ? { day, text } : w))))
      : await attempt(
          () => leave(text, nextFree(waiting)),
          (d) => `Opens on ${fmtKey(d)}`,
          (d) => (waiting = [...waiting, { day: d, text }].sort((a, b) => (a.day < b.day ? -1 : 1))),
        );
    if (ok) {
      if (!day) kept.clear();
      editing = null;
      box.value = kept.text();
      paint();
    }
  });
  $("#hl-cancel", s.el).onclick = () => {
    editing = null;
    box.value = kept.text();
    paint();
  };

  // Midnight passes while this is open: what just opened leaves the list.
  const off = onChange((w) => w === "daily" && !busy && load());
  load();
  setTimeout(() => box.focus(), 60);
}

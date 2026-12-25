/* "Why this song": one short line from each of them about a song.
     whys/{uid}            { notes: { playlistId: line } }, each writes only their own, both read
     recordings/{id}.why   the line for one of his own songs. It lives on the song, so it's behind the same lock
   He writes on songs marked as added by him, she on hers, both on songs marked both.
   A line that's there stays when that mark changes, and its writer can still change it. */
import { S, emit } from "./state.js";
import { $, $$, esc, toast } from "./ui.js";
import { db, doc, collection, onSnapshot, runTransaction, serverTimestamp } from "./fb.js";
import { keepWords } from "./drafts.js";
import { adderOf, recKey, isRec, recId } from "./daily.js";
import { recWhy, saveRecWhy, isMarked } from "./recordings.js";

export const MAX_WHY = 140;
/** One line, without the marks that turn text around. */
export const cleanWhy = (v) =>
  String(v || "")
    .replace(/[\p{Cc}\u2028\u2029]/gu, " ")
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim();

let notes = null; // { uid: { id: line } }, or null until the database has answered

export function watchWhys() {
  notes = null;
  return onSnapshot(
    collection(db, "whys"),
    (snap) => {
      notes = Object.fromEntries(snap.docs.map((d) => [d.id, d.data().notes || {}]));
      emit("whys");
    },
    (e) => console.warn("whys", e),
  );
}

const keyOf = (song) => (song.rec ? recKey(song.rec) : song.id);
function lineOf(key, uid) {
  if (isRec(key)) return uid === S.p.mazUid ? cleanWhy(recWhy(recId(key))) : "";
  const mine = (notes && notes[uid]) || {};
  return Object.hasOwn(mine, key) ? cleanWhy(mine[key]) : "";
}

/** The lines of a song: [{ uid, text }], his first. */
export const whysOf = (key) => (S.p ? [S.p.mazUid, S.p.nenaUid] : []).map((uid) => ({ uid, text: lineOf(key, uid) })).filter((l) => l.text);

/** May I write one here? A song of his is only ever his to write on. */
function mayWrite(key) {
  if (isRec(key)) return S.p.isMaz;
  return !!notes && ([S.p.isMaz ? "M" : "N", "B"].includes(adderOf(key)) || !!lineOf(key, S.p.uid));
}

const lineHtml = (l) => `<span class="why">${S.p.face(l.uid)}<span class="why-text"><small>${S.p.htmlOf(l.uid)}</small><span class="why-words">${esc(l.text)}</span></span></span>`;
/** The lines, to read. */
export const whyHtml = (key) => whysOf(key).map(lineHtml).join("");

/** Saves now or throws. "" takes the line away. */
async function save(key, text) {
  if (isRec(key)) return saveRecWhy(recId(key), text);
  const uid = S.p.uid;
  const ref = doc(db, "whys", uid);
  await Promise.race([
    runTransaction(db, async (tx) => {
      // The newest copy: another line may have been written on another device.
      const now = await tx.get(ref);
      const next = { ...((now.exists() && now.data().notes) || {}) };
      if (text) next[key] = text;
      else delete next[key];
      tx.set(ref, { notes: next, updatedAt: serverTimestamp() });
    }),
    new Promise((_, no) => setTimeout(() => no(new Error("no answer")), 20000)),
  ]);
  // Shown at once; the live copy says the same a moment later.
  if (!S.user || S.user.uid !== uid) return;
  const mine = { ...((notes && notes[uid]) || {}), [key]: text };
  notes = { ...(notes || {}), [uid]: mine };
  emit("whys");
}

/** On a song's own sheet: the lines, and for whoever may write one, a way to.
    `changed` runs after a save. */
export function mountWhy(el, key, changed = () => {}) {
  const uid = S.p.uid;
  let busy = false;
  const read = (focus) => {
    const mine = lineOf(key, uid);
    // Somebody else's to write, and there's nothing: said softly, and only here.
    const none = !mayWrite(key) && (isRec(key) || notes) ? `<p class="muted small">no note here yet</p>` : "";
    el.innerHTML = `${whyHtml(key) || none}${mayWrite(key) ? `<button type="button" class="link small" data-why-edit>${mine ? "change your line" : "say why this song"}</button>` : ""}`;
    el.hidden = !el.innerHTML;
    const b = $("[data-why-edit]", el);
    if (b) b.onclick = write;
    if (b && focus) b.focus({ preventScroll: true });
  };
  const write = () => {
    const mine = lineOf(key, uid);
    // Easy to forget: the birthday mark is a secret, a line on a playlist song isn't.
    const note = isRec(key) ? `${S.p.otherHtml} sees it once the song is open.` : S.p.isMaz && isMarked(key) ? `${S.p.otherHtml} can read this now, not only on her birthday.` : "";
    el.innerHTML = `
      ${whysOf(key).filter((l) => l.uid !== uid).map(lineHtml).join("")}
      <form class="why-form">
        <label class="field"><span>Why this song</span><textarea class="letter-input" rows="3" maxlength="${MAX_WHY}" placeholder="one line about it">${esc(mine)}</textarea></label>
        ${note ? `<p class="muted small">${note}</p>` : ""}
        <p class="form-msg" role="alert"></p>
        <div class="row-actions">
          <button type="button" class="btn btn-quiet" data-why-no>${mine ? "Leave it" : "Not now"}</button>
          ${mine ? `<button type="button" class="btn btn-quiet" data-why-rm>Remove</button>` : ""}
          <button class="btn btn-primary" type="submit">Save</button>
        </div>
      </form>`;
    const box = $("textarea", el);
    const kept = keepWords(box, "why:" + key, () => !mine);
    const msg = $(".form-msg", el);
    const go = async (text) => {
      if (busy) return;
      if (!navigator.onLine) return void (msg.textContent = "No connection right now. Try again when you're back online.");
      msg.textContent = "";
      busy = true;
      $$("button", el).forEach((b) => (b.disabled = true));
      try {
        await save(key, text);
        kept.clear();
        toast(text ? "Saved" : "Removed");
        if (el.isConnected) read(true);
        changed();
      } catch (e) {
        console.warn("why", e);
        msg.textContent = "That didn't save. Try again.";
        $$("button", el).forEach((b) => (b.disabled = false));
      }
      busy = false;
    };
    $("[data-why-no]", el).onclick = () => {
      kept.clear();
      read(true);
    };
    if (mine) $("[data-why-rm]", el).onclick = () => go("");
    $("form", el).onsubmit = (e) => {
      e.preventDefault();
      const text = cleanWhy(box.value);
      if (!text && !mine) return box.focus();
      if (text === mine) return read(true);
      go(text);
    };
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  };
  read();
}

/* ---------------- in the player ---------------- */

/** Under the title while it plays. A long one is cut short; a tap shows all of it. */
export function paintPlayerWhy(song) {
  const el = $("#player-why");
  const list = song ? whysOf(keyOf(song)) : [];
  const html = list.map((l) => `<span class="why">${S.p.face(l.uid)}<span class="why-words"><b>${S.p.htmlOf(l.uid)}</b> <bdi>${esc(l.text)}</bdi></span></span>`).join("");
  if (el.dataset.html !== html) {
    el.dataset.html = html;
    el.innerHTML = html;
    el.classList.toggle("two", list.length > 1);
    el.setAttribute("aria-expanded", "false");
  }
  el.hidden = !list.length;
  document.body.classList.toggle("has-why", !!list.length);
}

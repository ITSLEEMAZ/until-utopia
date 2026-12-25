/* A note on the door: one or two lines from Maz near the top of the countdown, gone once it opens.
   Kept in settings/main as `doorNote`, which both can read. "" or nothing: no note. */
import { S, serverNow, launchAt } from "../state.js";
import { $, esc, ask, toast } from "../ui.js";
import { db, doc, setDoc } from "../fb.js";

const MAX = 140;
/** Up to four rows, without the marks that turn text around. */
export const cleanNote = (v) =>
  String(v || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{Cc}\n]/gu, " ")
    .replace(/[\u2028\u2029]/g, "\n")
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
    .split("\n")
    .map((r) => r.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 4)
    .join("\n")
    .slice(0, MAX);
const saved = () => cleanNote(S.settings && S.settings.doorNote);

/** On the countdown. Draws again by itself when the note or his name changes. `instead`: the note of
    tonight's star shape, which takes its place. */
export function paintDoorNote(el, instead = "") {
  if (!el) return;
  const text = saved();
  const html = instead ? instead : text
    ? `${text
        .split("\n")
        .map((r) => `<p>${esc(r)}</p>`)
        .join("")}<p class="door-from">— ${S.p.htmlOf(S.p.mazUid)}</p>`
    : "";
  if (el.dataset.html !== html) el.innerHTML = el.dataset.html = html;
  el.hidden = !html;
}

/* ---------------- writing it (Maz, in the admin sheet) ---------------- */

export function mountDoorNote(el) {
  el.innerHTML = `
    <label class="field"><span>A note on the door</span>
      <textarea class="letter-input" id="dn-text" rows="2" maxlength="${MAX}" placeholder="one or two lines, only on the countdown">${esc(saved())}</textarea></label>
    <p class="muted small">${S.p.otherHtml} sees it near the top, signed with your name, until it opens. Leave it empty and nothing shows.</p>
    <p class="form-msg" id="dn-msg" role="alert"></p>
    <button class="btn btn-quiet" id="dn-save">Save the note</button>`;
  const box = $("#dn-text", el);
  const b = $("#dn-save", el);
  const msg = $("#dn-msg", el);
  let last = saved();
  b.onclick = async () => {
    msg.textContent = "";
    if (!S.settingsKnown) return void (msg.textContent = "This hasn't loaded yet. Wait a moment, then try again.");
    if (!navigator.onLine) return void (msg.textContent = "No connection right now. Try again when you're back online.");
    const text = cleanNote(box.value);
    // On the countdown she sees it at once. Later nobody does.
    if (text !== saved() && serverNow() < launchAt() && !(await ask(text ? "Put this on the door?" : "Take the note down?", { yes: text ? "Put it up" : "Take it down", detail: `${S.p.other} sees that right away.` }))) return;
    if (!navigator.onLine) return void (msg.textContent = "No connection right now. Try again when you're back online.");
    b.disabled = true;
    try {
      await Promise.race([setDoc(doc(db, "settings", "main"), { doorNote: text }, { merge: true }), new Promise((_, no) => setTimeout(() => no(new Error("no answer")), 15000))]);
      last = box.value = text;
      toast(text ? "The note is on the door" : "The note is gone");
    } catch (e) {
      console.warn("door note", e);
      msg.textContent = "That didn't save. Try again.";
    }
    b.disabled = false;
  };
  /** The settings arrived, or changed on another device: shown, unless he's writing. */
  return () => {
    if (box.value !== last) return;
    last = box.value = saved();
  };
}

/* Things Nena would like added to this place: suggestions/{id}.
   The only status she ever sees is "added ✓". What Maz has looked at or tidied
   away stays on his device, so it can't reach her. */
import { S, emit } from "./state.js";
import { $, $$, esc, openSheet, ask, toast, store } from "./ui.js";
import { keepWords } from "./drafts.js";
import { db, doc, collection, onSnapshot, query, orderBy, updateDoc, runTransaction, serverTimestamp } from "./fb.js";

const MAX = 300;
const all = () => query(collection(db, "suggestions"), orderBy("createdAt", "desc"));
const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));

/* ---------------- hers ---------------- */

export function suggestSheet() {
  let list = [];
  let busy = false;
  const s = openSheet(
    `<h3 class="sheet-title">Suggest something for this place</h3>
     <form id="sg-form">
       <label class="field"><span class="sr-only">Your suggestion</span><textarea id="sg-text" class="letter-input" rows="4" maxlength="${MAX}" placeholder="it would be nice if…"></textarea></label>
       <p class="form-msg" id="sg-msg" role="alert"></p>
       <button class="btn btn-primary btn-block" id="sg-save" type="submit">Suggest it</button>
     </form>
     <div id="sg-list"></div>`,
    { label: "Suggest something for this place", onClose: () => off() },
  );
  const box = $("#sg-text", s.el);
  const msg = $("#sg-msg", s.el);
  const kept = keepWords(box, "suggestion");

  // Transactions need a connection: it either saves now or says so.
  const attempt = async (fn, done) => {
    if (busy) return;
    msg.textContent = "";
    if (!navigator.onLine) return void (msg.textContent = "No connection right now. Try again when you're back online.");
    busy = $("#sg-save", s.el).disabled = true;
    try {
      await runTransaction(db, fn);
      toast(done);
      return true;
    } catch (e) {
      console.warn("suggestions", e);
      msg.textContent = "That didn't save. Try again.";
    } finally {
      busy = $("#sg-save", s.el).disabled = false;
    }
  };

  const paint = () => {
    $("#sg-list", s.el).innerHTML = list.length
      ? `<h4 class="section-title">Yours so far</h4>${list
          .map(
            (x) => `<div class="past-line">${esc(x.text)}
              <span class="line-actions">${x.addedAt ? `<span class="done-mark">added ✓</span>` : `<button class="link small" data-remove="${esc(x.id)}">remove</button>`}</span></div>`,
          )
          .join("")}`
      : "";
    $$("[data-remove]", s.el).forEach(
      (b) =>
        (b.onclick = async () => {
          if (await ask("Remove this suggestion?", { yes: "Remove" })) attempt(async (tx) => tx.delete(doc(db, "suggestions", b.dataset.remove)), "Removed");
        }),
    );
  };

  $("#sg-form", s.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = box.value.trim();
    if (!text) return box.focus();
    const ok = await attempt(async (tx) => tx.set(doc(collection(db, "suggestions")), { text, by: S.user.uid, createdAt: serverTimestamp(), addedAt: null }), "Suggested");
    if (ok) {
      kept.clear();
      box.value = "";
    }
  });

  const off = onSnapshot(
    all(),
    (snap) => {
      list = rows(snap);
      paint();
    },
    (e) => console.warn("suggestions", e),
  );
  setTimeout(() => box.focus(), 60);
}

/* ---------------- his ---------------- */

let his = null; // null until loaded
const KEYS = { seen: "suggestions-seen", tidy: "suggestions-tidied" };
const ids = (k) => store.get(KEYS[k], []);

/** Maz only: keep his copy fresh. Returns the unsubscribe. */
export function watchSuggestions() {
  his = null;
  return onSnapshot(
    all(),
    (snap) => {
      his = rows(snap);
      emit("suggestions");
    },
    (e) => console.warn("suggestions", e),
  );
}

/** Is there one he hasn't looked at yet? */
export const newSuggestion = () => !!(S.p && S.p.isMaz && his && his.some((x) => !x.addedAt && !ids("seen").includes(x.id)));

/** The "Her suggestions" part of the admin sheet. */
export function paintSuggestions(box) {
  if (!box) return;
  if (!his) return void (box.innerHTML = `<p class="muted small">…</p>`);
  const tidied = ids("tidy");
  const row = (x) => `
    <div class="past-line">${esc(x.text)}
      <span class="line-actions">
        <button class="link small" data-added="${esc(x.id)}">${x.addedAt ? "added ✓ · undo" : "mark as added"}</button>
        <button class="link small" data-tidy="${esc(x.id)}">${tidied.includes(x.id) ? "bring back" : "tidy away"}</button>
      </span></div>`;
  const out = his.filter((x) => !tidied.includes(x.id));
  const away = his.filter((x) => tidied.includes(x.id));
  const open = !!$("details[open]", box);
  box.innerHTML = `
    ${out.length ? out.map(row).join("") : `<p class="muted small">Nothing here right now.</p>`}
    ${away.length ? `<details class="fold"${open ? " open" : ""}><summary>Tidied away</summary>${away.map(row).join("")}</details>` : ""}`;
  $$("[data-added]", box).forEach(
    (b) =>
      (b.onclick = async () => {
        const x = his.find((i) => i.id === b.dataset.added);
        if (!x) return;
        b.disabled = true;
        try {
          await updateDoc(doc(db, "suggestions", x.id), { addedAt: x.addedAt ? null : serverTimestamp() });
        } catch (e) {
          console.warn("suggestions", e);
          b.disabled = false;
          toast("Didn't save.");
        }
      }),
  );
  $$("[data-tidy]", box).forEach(
    (b) =>
      (b.onclick = () => {
        const id = b.dataset.tidy;
        store.set(KEYS.tidy, tidied.includes(id) ? tidied.filter((i) => i !== id) : [...tidied, id]);
        paintSuggestions(box);
      }),
  );
  store.set(KEYS.seen, his.map((x) => x.id));
}

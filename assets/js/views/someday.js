/* Someday: the life they're waiting for. Both add lines; lines get ticked. */
import { S, toDate } from "../state.js";
import { $, $$, esc, openSheet, ask, toast, buzz, keepFocus, sent, LATER } from "../ui.js";
import { keepWords } from "../drafts.js";
import { fmtLong } from "../time.js";
import { db, doc, collection, setDoc, updateDoc, deleteDoc, serverTimestamp } from "../fb.js";

let root;

export function mount(el) {
  root = el;
  render();
}
export function update(what) {
  if (!what || what === "someday") render();
}

const by = (uid) => (uid === S.user.uid ? "you" : S.p.htmlOf(uid));

const render = () => keepFocus(root, draw);
function draw() {
  const items = S.someday;
  root.innerHTML = `
    <header class="top"><h1 class="page-title">Someday</h1></header>
    <p class="lede">The life we're waiting for</p>
    ${
      !S.somedayLoaded
        ? `<p class="muted">…</p>`
        : items.length
          ? `<ul class="someday">${items
              .map(
                (i) => `
            <li class="${i.doneAt ? "done" : ""}">
              <button class="someday-row" data-id="${esc(i.id)}">
                <span class="someday-text">${esc(i.text)}</span>
                <small>${i.doneAt ? `✓ done · ${esc(fmtLong(toDate(i.doneAt)))}` : `added by ${by(i.by)}`}</small>
              </button>
            </li>`,
              )
              .join("")}</ul>`
          : `<p class="calm muted">An empty page, for now. Write the first thing you're waiting for.</p>`
    }
    <button class="btn btn-quiet btn-block" id="add-someday">+ Add to someday</button>`;
  $("#add-someday", root).onclick = addLine;
  $$("[data-id]", root).forEach((b) => (b.onclick = () => lineSheet(b.dataset.id)));
}

function addLine() {
  const s = openSheet(
    `<h3 class="sheet-title">Someday…</h3>
     <form id="sd-form">
       <label class="field"><span class="sr-only">Someday line</span><input id="sd-text" maxlength="140" autocomplete="off" placeholder="a kitchen with a window that faces east" required /></label>
       <button class="btn btn-primary btn-block" type="submit">Add it</button>
     </form>`,
    { className: "sheet-small", label: "Add to someday" },
  );
  const kept = keepWords($("#sd-text", s.el), "someday");
  const ref = doc(collection(db, "someday")); // one per sheet, so a second tap can't add it twice
  const add = $("[type=submit]", s.el);
  $("#sd-form", s.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("#sd-text", s.el).value.trim();
    if (!text || add.disabled) return;
    if (!navigator.onLine) return toast("No connection right now. Try again when you're back online.");
    add.disabled = true;
    try {
      await setDoc(ref, { text, by: S.user.uid, createdAt: serverTimestamp(), doneAt: null, doneBy: null });
      kept.clear();
      s.close();
    } catch {
      toast("That didn't save. Try again.");
    }
    add.disabled = false;
  });
  setTimeout(() => $("#sd-text", s.el).focus(), 60);
}

function lineSheet(id) {
  const i = S.someday.find((x) => x.id === id);
  if (!i) return;
  const mine = i.by === S.user.uid;
  const s = openSheet(
    `<p class="meta">added by ${by(i.by)}</p>
     <h3 class="sheet-title someday-big">${esc(i.text)}</h3>
     ${i.doneAt ? `<p class="done-note">✓ done · ${esc(fmtLong(toDate(i.doneAt)))}</p>` : ""}
     <div class="row-actions">
       ${i.doneAt ? `<button class="btn btn-quiet" id="sd-undo">Not yet, after all</button>` : `<button class="btn btn-primary" id="sd-done">We did it ✓</button>`}
       ${mine ? `<button class="btn btn-quiet" id="sd-del">Remove</button>` : ""}
     </div>`,
    { className: "sheet-small", label: "Someday line" },
  );
  const ref = doc(db, "someday", id);
  const done = $("#sd-done", s.el);
  if (done)
    done.onclick = async () => {
      buzz(15);
      try {
        const now = await sent(updateDoc(ref, { doneAt: serverTimestamp(), doneBy: S.user.uid }));
        s.close();
        toast(now ? "Done ✓" : LATER);
      } catch {
        toast("That didn't save.");
      }
    };
  const undo = $("#sd-undo", s.el);
  if (undo)
    undo.onclick = async () => {
      try {
        const now = await sent(updateDoc(ref, { doneAt: null, doneBy: null }));
        s.close();
        if (!now) toast(LATER);
      } catch {
        toast("That didn't save.");
      }
    };
  const del = $("#sd-del", s.el);
  if (del)
    del.onclick = async () => {
      if (!(await ask("Remove this line?", { yes: "Remove" }))) return;
      try {
        const now = await sent(deleteDoc(ref));
        s.close();
        if (!now) toast(LATER);
      } catch {
        toast("Couldn't remove it.");
      }
    };
}

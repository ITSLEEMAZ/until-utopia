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

/* A song is kept as "♪ name" and its link on the next line, so nothing new is needed in the database. */
const SONG = /^♪ (.+)\n(https:\/\/\S+)$/;
const isSong = (x) => SONG.test(x.text);
/** Ready for the page: a song with its link, or the words. */
export function ideaHtml(text) {
  const [, name, link] = SONG.exec(text) || [];
  return link ? `<span aria-hidden="true">♪</span> <bdi>${esc(name)}</bdi> <a class="link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">listen</a>` : esc(text);
}
/** What was pasted → a clean https address, or "". Apps share words around it. */
function linkFrom(text) {
  try {
    const u = new URL((/https?:\/\/\S+/i.exec(text) || [text.trim()])[0]);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".") || u.username) return "";
    u.protocol = "https:";
    // Who shared it, and from where, isn't part of the song.
    for (const k of [...u.searchParams.keys()]) if (/^(si|utm_.*|feature|igsh|fbclid|context|pi)$/i.test(k)) u.searchParams.delete(k);
    return u.href;
  } catch {
    return "";
  }
}

/** From the song pickers: one she'd like Maz to sing. */
export const suggestSong = (name = "") => suggestSheet({ song: true, name });

export function suggestSheet({ song = false, name = "" } = {}) {
  const title = song ? "Suggest a song" : "Suggest something for this place";
  let list = [];
  let busy = false;
  const s = openSheet(
    `<h3 class="sheet-title">${title}</h3>
     ${song ? `<p class="muted small">${S.p.otherHtml} gets the link. Once it's sung and added, you can pick it.</p>` : ""}
     <form id="sg-form" novalidate>
       ${
         song
           ? `<label class="field"><span>A link to it</span><input type="url" id="sg-text" inputmode="url" autocomplete="off" placeholder="Spotify, YouTube, anywhere" /></label>
       <label class="field"><span>Title and artist</span><input type="text" id="sg-name" maxlength="100" autocomplete="off" value="${esc(name.trim().slice(0, 100))}" /></label>`
           : `<label class="field"><span class="sr-only">Your suggestion</span><textarea id="sg-text" class="letter-input" rows="4" maxlength="${MAX}" placeholder="it would be nice if…"></textarea></label>`
       }
       <p class="form-msg" id="sg-msg" role="alert"></p>
       <button class="btn btn-primary btn-block" id="sg-save" type="submit">Suggest it</button>
     </form>
     <div id="sg-list"></div>`,
    { label: title, onClose: () => off() },
  );
  const box = $("#sg-text", s.el);
  const msg = $("#sg-msg", s.el);
  const kept = song ? null : keepWords(box, "suggestion");
  const named = $("#sg-name", s.el);
  let auto = "";
  if (song)
    box.addEventListener("input", async () => {
      // Spotify tells a song's title: one thing less to type.
      const link = linkFrom(box.value);
      const [, id] = /open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/([A-Za-z0-9]{22})/.exec(link) || [];
      if (!id || (named.value.trim() && named.value !== auto)) return;
      const got = await import("./songs.js").then((m) => m.resolveLink(id)).catch(() => null);
      if (!got || got.title === "a song" || linkFrom(box.value) !== link || (named.value.trim() && named.value !== auto)) return;
      named.value = auto = [got.title, got.artist].filter(Boolean).join(", ").slice(0, 100);
    });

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
    const shown = song ? list.filter(isSong) : list;
    $("#sg-list", s.el).innerHTML = shown.length
      ? `<h4 class="section-title">Yours so far</h4>${shown
          .map(
            (x) => `<div class="past-line">${ideaHtml(x.text)}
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
    let text = box.value.trim();
    if (!text) return box.focus();
    if (song) {
      const link = linkFrom(text);
      const words = named.value.replace(/\s+/g, " ").trim();
      msg.textContent = !link ? "That doesn't look like a link. Copy it from where you hear the song." : link.length > MAX - 105 ? "That link is too long. Try the one from the share button." : !words ? "Write its title too." : "";
      if (msg.textContent) return (link ? named : box).focus();
      text = `♪ ${words}\n${link}`;
    }
    const ok = await attempt(async (tx) => tx.set(doc(collection(db, "suggestions")), { text, by: S.user.uid, createdAt: serverTimestamp(), addedAt: null }), "Suggested");
    if (ok) {
      if (kept) kept.clear();
      box.value = "";
      if (named) named.value = auto = "";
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
    <div class="past-line">${ideaHtml(x.text)}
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

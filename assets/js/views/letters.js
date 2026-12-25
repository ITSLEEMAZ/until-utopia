/* Letters: From Maz / From you / Kept / Meanwhile, writing, seals, stamps. */
import { S, onChange, addStar, toDate, ts, readOpened } from "../state.js";
import { $, $$, esc, openSheet, ask, toast, buzz, store, reduceMotion, keepFocus, isDenied, sent, LATER } from "../ui.js";
import { SEALS, WHEN, STAMPS, sealHtml, stampHtml } from "../seals.js";
import { songRow, pickSong } from "../songs.js";
import { freshSong, forLetter, readUses, writeUses, letterUse } from "../recordings.js";
import { fmtShort, fmtWhen, fmtLong, inWords, dayKey, addDays, midnightOf, until } from "../time.js";
import { CAPSULE_DAY } from "../config.js";
import { db, doc, collection, writeBatch, runTransaction, updateDoc, serverTimestamp, deleteField } from "../fb.js";
import { letterSent, letterDone } from "../push.js";
import { letterFirstNight, postmark } from "../firstnight.js";
import { letterHtml, goodLines, key as placeKey, MAX_LINES } from "../underline.js";
import { drafts, saveDraft, dropDraft, draftOf, words } from "../drafts.js";
import { readAll, look } from "../find.js";
import { mountMeanwhile, unmountMeanwhile } from "./meanwhile.js";

let root;
let sub = "in";
let q = ""; // what is being looked for
let reading = false;
let missed = 0;

/* ---------------- helpers used by Home too ---------------- */

export function isReady(l, now = new Date()) {
  if (l.condition !== "date") return true;
  const o = toDate(l.opensAt);
  return !!o && now >= o;
}

const stampsOf = (l) => Object.values(l.stamps || {}).flat();

export function letterCondition(l, { forSender = false } = {}) {
  const opened = toDate(l.openedAt);
  const o = toDate(l.opensAt);
  const st = stampsOf(l);
  const stamps = st.length ? " · " + st.join(" ") : "";
  if (opened) return `opened ${fmtShort(opened)}${stamps}`;
  if (l.condition === "date") {
    const capsule = l.sealKind === "capsule" ? "time capsule · " : "";
    if (o && Date.now() >= o.getTime()) return forSender ? `${capsule}ready since ${fmtShort(o)} · not opened yet` : `${capsule}ready to open`;
    return `${capsule}${forSender ? "sealed until" : "opens"} ${o ? fmtWhen(o) : "soon"}`;
  }
  if (l.condition === "when") return `open when ${l.whenText || "you need it"}${forSender ? " · not opened yet" : ""}`;
  return forSender ? "not opened yet" : "open now";
}

/* ---------------- the list ---------------- */

export function mount(el, ctx) {
  root = el;
  const a = (ctx.arg && ctx.arg[0]) || store.get("letters-sub", "in");
  sub = ["in", "out", "kept", "meanwhile"].includes(a) ? a : "in";
  render();
}
export function unmount() {
  unmountMeanwhile();
}
export function update(what) {
  if (sub === "meanwhile") return;
  if (!what || what === "letters") renderList();
}

function render() {
  store.set("letters-sub", sub);
  q = "";
  const labels = { in: `From ${S.p.otherHtml}`, out: "From you", kept: "Kept", meanwhile: "Meanwhile" };
  root.innerHTML = `
    <header class="top"><h1 class="page-title">Letters</h1></header>
    <nav class="subtabs" aria-label="Letters">
      ${Object.entries(labels)
        .map(([k, v]) => `<a href="#/letters/${k}" class="${k === sub ? "on" : ""}"${k === sub ? ` aria-current="page"` : ""}>${v}</a>`)
        .join("")}
    </nav>
    <div id="find-letter"></div>
    <div id="letters-body"></div>`;
  const tabs = $(".subtabs", root);
  tabs.scrollLeft = $(".on", tabs).offsetLeft - tabs.clientWidth / 2; // on a narrow screen the last ones are off the edge
  unmountMeanwhile();
  if (sub === "meanwhile") return mountMeanwhile($("#letters-body", root));
  renderList();
}

function row(l, forSender, bit) {
  return `
    <button class="row" data-letter="${esc(l.id)}">
      ${sealHtml(l.sealDesign || l.sealKind, 34)}
      <span class="row-text">
        <b>${esc(l.title || "a letter")}</b>
        <small>${esc(letterCondition(l, { forSender }))}</small>
        ${bit ? `<small class="found-bit" dir="auto">${esc(bit[0])}<mark>${esc(bit[1])}</mark>${esc(bit[2])}</small>` : ""}
      </span>
      ${letterFirstNight(l) ? postmark() : ""}
    </button>`;
}

/* Once there are enough letters to lose one in: a place to look for it. */
const ENOUGH = 8;
function findBox() {
  const box = $("#find-letter", root);
  if (!box || box.firstElementChild || S.letters.length <= ENOUGH) return;
  box.innerHTML = `
    <label class="field"><span class="sr-only">Find a letter</span><input type="search" id="find-q" autocomplete="off" enterkeyhint="search" placeholder="find a letter" /></label>
    <p class="sr-only" role="status" id="find-said"></p>`;
  const input = $("input", box);
  input.oninput = () => {
    const had = q;
    q = input.value.trim();
    if (q && !had) readWords();
    renderList();
  };
  input.onkeydown = (e) => e.key === "Enter" && input.blur(); // puts the keyboard away
}
async function readWords() {
  if (reading) return;
  reading = true;
  missed = await readAll().catch(() => 1);
  reading = false;
  if (q && S.user) renderList();
}
function foundHtml() {
  const list = look(q);
  const none = !list.length && !reading ? "No letter with those words." : "";
  const rest = reading ? "looking inside the letters…" : missed ? "Some letters couldn't be looked through right now." : "";
  $("#find-said", root).textContent = list.length ? `${list.length} ${list.length === 1 ? "letter" : "letters"} found` : none;
  return `
    ${list.length ? `<div class="rows">${list.map((x) => row(x.letter, x.letter.from === S.user.uid, x.bit)).join("")}</div>` : ""}
    ${none ? `<p class="calm muted">${none}</p>` : ""}
    ${rest ? `<p class="muted small">${rest}</p>` : ""}`;
}

const renderList = () => keepFocus($("#letters-body", root), drawList);
function drawList() {
  const body = $("#letters-body", root);
  if (!body) return;
  const uid = S.user.uid;
  findBox();
  if (q) {
    body.innerHTML = foundHtml();
    $$("[data-letter]", body).forEach((b) => (b.onclick = () => openLetter(b.dataset.letter)));
    return;
  }
  let html = "";
  if (!S.lettersLoaded) {
    html = `<p class="muted">opening the box…</p>`;
  } else if (sub === "in") {
    // What can be opened now comes first.
    const mine = S.letters.filter((l) => l.to === uid);
    const now = (l) => !l.openedAt && l.condition !== "when" && isReady(l);
    const list = [...mine.filter(now), ...mine.filter((l) => !now(l))];
    html = list.length ? `<div class="rows">${list.map((l) => row(l, false)).join("")}</div>` : `<p class="calm muted">Nothing here yet. When ${S.p.otherHtml} writes, it lands here.</p>`;
  } else if (sub === "out") {
    const list = S.letters.filter((l) => l.from === uid);
    html = list.length ? `<div class="rows">${list.map((l) => row(l, true)).join("")}</div>` : `<p class="calm muted">The letters you write live here.</p>`;
  } else if (sub === "kept") {
    const mine = S.letters.filter((l) => l.keptBy && l.keptBy[uid]);
    const theirs = S.letters.filter((l) => l.keptBy && l.keptBy[S.p.otherUid]);
    html = `
      <h2 class="section-title">You kept</h2>
      ${mine.length ? `<div class="rows">${mine.map((l) => row(l, l.from === uid)).join("")}</div>` : `<p class="muted small">Tap ⌂ or "Keep it" on a letter to file it here.</p>`}
      <h2 class="section-title">${S.p.otherHtml} kept</h2>
      ${theirs.length ? `<div class="rows">${theirs.map((l) => row(l, l.from === uid)).join("")}</div>` : `<p class="muted small">Nothing in this drawer yet.</p>`}`;
  }
  body.innerHTML = (sub === "out" ? `<button class="btn btn-primary btn-block" id="write">Write a letter</button>${unsentHtml(html)}` : "") + html;
  if (sub === "out") $("#write", body).onclick = () => writeLetter();
  $$("[data-draft]", body).forEach((b) => (b.onclick = () => writeLetter(b.dataset.draft)));
  $$("[data-letter]", body).forEach((b) => (b.onclick = () => openLetter(b.dataset.letter)));
}

/* The ones not sent yet, above the ones that were. */
function unsentHtml(rest) {
  const list = drafts();
  if (!list.length) return "";
  const name = (d) => (d.title || "").trim() || (d.text || "").trim().split("\n")[0].slice(0, 80) || "a letter";
  return `
    <h2 class="section-title">Not sent yet</h2>
    <div class="rows">${list
      .map(
        (d) => `<button class="row" data-draft="${esc(d.id)}">
          <span class="seal seal-none" style="--size:34px" aria-hidden="true"><span>✎&#xFE0E;</span></span>
          <span class="row-text"><b>${esc(name(d))}</b><small>only on this phone · ${esc(fmtShort(new Date(d.at)))}</small></span>
        </button>`,
      )
      .join("")}</div>
    ${rest.includes("data-letter") ? `<h2 class="section-title">Sent</h2>` : ""}`;
}

/* ---------------- opening ---------------- */

export async function openLetter(id) {
  const l = S.letters.find((x) => x.id === id);
  if (!l) return;
  const uid = S.user.uid;
  if (l.to === uid && !l.openedAt) {
    if (l.condition === "date" && !isReady(l)) return sealedSheet(l);
    if (l.condition === "when") {
      const ok = await ask("Open it now?", { yes: "Open it", detail: `It's for when ${l.whenText || "you need it"}.` });
      if (!ok) return;
    }
    return breakSheet(l);
  }
  return readSheet(l);
}

function sealedSheet(l, note = "") {
  const o = toDate(l.opensAt);
  openSheet(
    `<div class="sealed-view">
      ${sealHtml(l.sealDesign || l.sealKind, 84, "seal-big")}
      <p class="meta">${l.sealKind === "capsule" ? "time capsule" : "sealed"}</p>
      <h3 class="sheet-title">${esc(l.title || "a letter")}</h3>
      <p>${o ? `Opens ${esc(fmtLong(o))}, at midnight.` : "It isn't time yet. Try again in a moment."}</p>
      <p class="muted">${o ? esc(inWords(o)) : ""}</p>
      ${note ? `<p class="muted small">${esc(note)}</p>` : ""}
    </div>`,
    { className: "sheet-paper", label: "Sealed letter" },
  );
}

async function fetchBody(l) {
  const snap = await readOpened(doc(db, "letters", l.id, "body", "content"));
  if (!snap.exists()) return { text: "", song: null };
  const data = snap.data();
  const rec = data.song && data.song.rec;
  return { ...data, song: await freshSong(data.song), rec };
}

function breakSheet(l) {
  const sheet = openSheet(
    `<div class="envelope-view">
      <p class="meta from-line">from ${S.p.face(l.from)}${S.p.htmlOf(l.from)}</p>
      <h3 class="sheet-title">${esc(l.title || "a letter")}</h3>
      <div class="envelope">
        <svg class="flap" viewBox="0 0 300 200" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0 L150 124 L300 0" /></svg>
        <button class="seal-button" id="break" aria-label="Break the seal">${sealHtml(l.sealDesign || l.sealKind, 76, "seal-big")}</button>
      </div>
      <p class="muted small">tap the seal to open it</p>
    </div>`,
    { className: "sheet-paper", label: "A sealed letter" },
  );
  const body = fetchBody(l);
  body.catch(() => {});
  // The whole envelope and the words open it too.
  for (const x of [$(".envelope", sheet.el), $(".envelope + p", sheet.el)]) x.onclick = (e) => !e.target.closest("button") && $("#break", sheet.el).click();
  $("#break", sheet.el).onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    buzz(20);
    const seal = $(".seal", btn);
    seal.classList.add(reduceMotion() ? "fade-out" : "breaking");
    const wait = new Promise((r) => setTimeout(r, reduceMotion() ? 200 : 600));
    try {
      const [content] = await Promise.all([body, wait]);
      try {
        await sent(updateDoc(doc(db, "letters", l.id), { openedAt: serverTimestamp() }));
        if (l.condition === "date") letterDone(l.id);
      } catch (err) {
        console.warn("openedAt", err);
      }
      showLetter(sheet, l, content, true);
    } catch (err) {
      sheet.close();
      if (isDenied(err)) sealedSheet(l, l.opensAt ? "Not quite yet." : "");
      else toast("Couldn't open it right now. Try again in a moment.");
    }
  };
}

async function readSheet(l) {
  const sheet = openSheet(`<p class="muted">unfolding…</p>`, { className: "sheet-paper", label: "Letter" });
  try {
    const content = await fetchBody(l);
    showLetter(sheet, l, content, false);
  } catch (err) {
    if (isDenied(err)) {
      sheet.close();
      sealedSheet(l);
    } else {
      sheet.body.innerHTML = `<p class="muted">Couldn't open it right now. Try again in a moment.</p>`;
    }
  }
}

function showLetter(sheet, l0, content, fresh) {
  const uid = S.user.uid;
  const id = l0.id;
  const cur = () => S.letters.find((x) => x.id === id) || l0;
  const lines = underlining(sheet, content.text, cur);
  const paint = () => {
    const l = cur();
    const toMe = l.to === uid;
    const created = toDate(l.createdAt);
    const pressed = Object.entries(l.stamps || {}).flatMap(([u, arr]) => (arr || []).map((g) => stampHtml(g, l.id + u)));
    const mine = (l.stamps && l.stamps[uid]) || [];
    const kept = !!(l.keptBy && l.keptBy[uid]);
    sheet.body.innerHTML = `
      <article class="letter${fresh ? " unfold" : ""}">
        <div class="letter-stamps">${pressed.join("")}</div>
        <p class="meta">${created ? esc(fmtLong(created)) : ""} · ${esc(conditionLabel(l))}</p>
        <h3 class="letter-title">${esc(l.title || "")}</h3>
        <div class="letter-text"></div>
        <p class="sr-only" data-said></p>
        ${letterFirstNight(l) ? postmark() : ""}
        <p class="hand sig sig-face"><span>— ${S.p.htmlOf(l.from)}</span>${S.p.face(l.from)}</p>
        ${content.song ? songRow(content.song, { label: "with this song" }) : ""}
      </article>
      ${
        toMe
          ? `<div class="letter-actions">
              <p class="meta">underline it <span class="muted">(tap a sentence, three at most)</span></p>
              <button class="link small on-focus" data-one-by-one aria-pressed="false">choose sentences one by one</button>
              <p class="meta">stamp it <span class="muted">(two at most)</span></p>
              <div class="stamp-row">
                ${STAMPS.map(
                  (s) =>
                    `<button class="stamp-btn${mine.includes(s.g) ? " on" : ""}" data-stamp="${s.g}" style="--c:${s.color}" aria-pressed="${mine.includes(s.g)}" aria-label="${esc(s.label)}"><span>${s.g}</span><small>${esc(s.label)}</small></button>`,
                ).join("")}
              </div>
              <div class="row-actions">
                <button class="btn btn-quiet" id="keep">${kept ? "Kept ⌂" : "Keep it"}</button>
                <button class="btn btn-quiet" id="send-star">Send a star ✦</button>
              </div>
            </div>`
          : !l.openedAt
            ? `<div class="row-actions"><button class="btn btn-quiet" id="unsend">Take it back</button></div>`
            : ""
      }`;
    fresh = false;
    lines.mount();
    $$("[data-stamp]", sheet.body).forEach((b) => (b.onclick = () => toggleStamp(cur(), b.dataset.stamp)));
    const keep = $("#keep", sheet.body);
    if (keep) keep.onclick = () => setKept(cur(), !kept);
    const star = $("#send-star", sheet.body);
    if (star)
      star.onclick = async () => {
        buzz(10);
        try {
          toast((await sent(addStar(1))) ? `A star for ${S.p.nameOf(cur().from)}` : LATER);
        } catch {
          toast("The star didn't go through.");
        }
      };
    const un = $("#unsend", sheet.body);
    if (un)
      un.onclick = async () => {
        if (!(await ask("Take this letter back?", { yes: "Take it back", detail: "It hasn't been opened. It will be gone for good." }))) return;
        try {
          const takeBack = (w) => {
            w.delete(doc(db, "letters", id, "body", "content"));
            w.delete(doc(db, "letters", id));
          };
          if (content.rec) {
            // Its recording locks again, unless something else has opened it.
            await runTransaction(db, async (tx) => {
              const uses = await readUses(tx, content.rec);
              takeBack(tx);
              if (uses) writeUses(tx, content.rec, uses, { remove: [letterUse(id)] });
            });
          } else {
            const b = writeBatch(db);
            takeBack(b);
            await b.commit();
          }
          letterDone(id);
          sheet.close();
          toast("Taken back");
        } catch {
          toast("Couldn't take it back. It may have just been opened.");
        }
      };
  };
  const paintAgain = () => keepFocus(sheet.body, paint);
  paint();
  // A sentence underlined doesn't draw the whole letter again: what's selected or in focus stays.
  const rest = () => JSON.stringify({ ...cur(), underlines: 0 });
  let was = rest();
  const off = onChange((w) => {
    if (w === "letters" && document.body.contains(sheet.el)) {
      if (was !== (was = rest())) paintAgain();
      else lines.paint();
    }
    if (!document.body.contains(sheet.el)) off();
  });
}

/* Underlining, in an open letter: the reader taps a sentence, both of them see the line. */
function underlining(sheet, text, cur) {
  let mine = null; // not saved yet
  let timer;
  let oneByOne = false; // with a keyboard or a screen reader: each sentence is a button
  const reader = () => cur().to === S.user.uid && !!cur().openedAt;
  const now = () => goodLines(mine || cur().underlines, text);
  const box = () => $(".letter-text", sheet.body);

  const paint = () => {
    const el = box();
    const tap = reader();
    if (mine && JSON.stringify(mine) === JSON.stringify(cur().underlines || [])) mine = null;
    const on = now().map(placeKey);
    const spans = $$("[data-s]", el);
    // The same sentences as before: only the lines change.
    if (tap && spans.length && on.every((k) => spans.some((s) => s.dataset.s === k))) spans.forEach((s) => s.classList.toggle("pen", on.includes(s.dataset.s)));
    else el.innerHTML = letterHtml(text, on, { tap });
    for (const s of $$("[data-s]", el)) {
      if (oneByOne) {
        s.setAttribute("role", "button");
        s.tabIndex = 0;
        s.setAttribute("aria-pressed", s.classList.contains("pen"));
      } else for (const a of ["role", "tabindex", "aria-pressed"]) s.removeAttribute(a);
    }
    $("[data-said]", sheet.body).textContent = on.length ? `${tap ? "You" : S.p.nameOf(cur().to)} underlined: ${now().map(([a, b]) => `“${text.slice(a, b)}”`).join(", ")}` : "";
  };

  const save = async () => {
    const what = mine;
    try {
      await updateDoc(doc(db, "letters", cur().id), { underlines: what });
    } catch (e) {
      console.warn("underline", e);
      if (mine === what) mine = null;
      if (document.body.contains(sheet.el)) paint();
      toast("That line didn't stay. Try again.");
    }
  };
  const toggle = (s) => {
    const has = now().map(placeKey);
    const k = s.dataset.s;
    if (!has.includes(k) && has.length >= MAX_LINES) return toast("Three at most. Tap one to take it away.");
    mine = has.includes(k) ? has.filter((x) => x !== k) : [...has, k];
    buzz(8);
    paint();
    // A moment later, so a double tap (choosing a word) saves nothing.
    clearTimeout(timer);
    timer = setTimeout(() => mine && save(), 450); // paint() clears `mine` when it's back to what's saved
  };

  const selected = () => !!String(getSelection() || "");
  const mount = () => {
    paint();
    const el = box();
    let had = false; // this tap only lets go of a selection
    el.onpointerdown = () => (had = selected());
    el.onclick = (e) => {
      const s = e.target.closest("[data-s]");
      if (s && !had && !selected() && !e.target.closest("a, button")) toggle(s);
      had = false;
    };
    el.onkeydown = (e) => {
      if (!e.target.dataset.s || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      toggle(e.target);
    };
    const b = $("[data-one-by-one]", sheet.body);
    if (!b) return;
    const say = () => {
      b.setAttribute("aria-pressed", oneByOne);
      b.textContent = oneByOne ? "just read again" : "choose sentences one by one";
    };
    say();
    b.onclick = () => {
      oneByOne = !oneByOne;
      say();
      paint();
      const first = $("[data-s]", box());
      if (oneByOne && first) first.focus();
    };
  };
  return { mount, paint };
}

function conditionLabel(l) {
  if (l.condition === "date") return l.sealKind === "capsule" ? "time capsule" : `${Date.now() < toDate(l.opensAt) ? "opens" : "opened on"} ${fmtShort(toDate(l.opensAt))}`;
  if (l.condition === "when") return `open when ${l.whenText || "you need it"}`;
  return "open now";
}

async function toggleStamp(l, g) {
  const uid = S.user.uid;
  const mine = [...((l.stamps && l.stamps[uid]) || [])];
  const has = mine.includes(g);
  if (!has && mine.length >= 2) return toast("Two stamps at most. Tap one to lift it.");
  const next = has ? mine.filter((x) => x !== g) : [...mine, g];
  buzz(12);
  const patch = { ["stamps." + uid]: next };
  if (!has && g === "⌂") patch["keptBy." + uid] = true;
  try {
    const now = await sent(updateDoc(doc(db, "letters", l.id), patch));
    if (!has && g === "★") await sent(addStar(1));
    if (!now) toast(LATER);
    else if (!has) toast(g === "⌂" ? "Stamped and kept" : g === "★" ? "Stamped, and a star in the sky" : "Stamped");
  } catch (e) {
    console.warn(e);
    toast("That stamp didn't stick. Try again.");
  }
}

async function setKept(l, on) {
  const uid = S.user.uid;
  try {
    const now = await sent(updateDoc(doc(db, "letters", l.id), { ["keptBy." + uid]: on ? true : deleteField() }));
    toast(!now ? LATER : on ? "Kept, in your drawer" : "Taken out of the drawer");
  } catch {
    toast("Couldn't do that right now.");
  }
}

/* ---------------- writing ---------------- */

const FULL = "This phone is full, so your letter can't be saved here. Send it, or copy the words somewhere, before you close this.";
const pressed = (b, on) => {
  b.classList.toggle("on", on);
  b.setAttribute("aria-checked", on);
};
const listAgain = () => root && root.isConnected && sub === "out" && renderList();
const KIND_SEAL = { now: "now", date: "date", capsule: "capsule" };

/** A new one, or one that isn't sent yet. Every change is on the phone at once, the seal too. */
export function writeLetter(id) {
  const draft = (id && draftOf(id)) || { id: doc(collection(db, "letters")).id, title: "", text: "", song: null };
  let { song = null, cond = "now", whenKind = "sleep", whenText: ownWhen = "", date = "", design = null } = draft; // design null = follow the kind
  let changed = false;
  const tomorrow = addDays(dayKey(), 1);
  const sheet = openSheet(
    `<h3 class="sheet-title">A letter for ${S.p.otherHtml}</h3>
     <label class="field">
       <span>On the envelope <span class="muted">(${S.p.otherHtml} sees this before opening)</span></span>
       <input id="w-title" maxlength="80" autocomplete="off" value="${esc(draft.title)}" placeholder="a title" />
     </label>
     <label class="field">
       <span>Your letter <span class="save-state" id="w-state"></span></span>
       <textarea id="w-text" class="letter-input" rows="9" placeholder="Write something for ${esc(S.p.other)} to keep…">${esc(draft.text)}</textarea>
     </label>
     <div class="field">
       <span>Song</span>
       <div id="w-song"></div>
     </div>
     <div class="field">
       <span>Seal it</span>
       <div class="chips" id="w-cond" role="radiogroup" aria-label="Seal it">
         <button class="chip" role="radio" data-cond="now">Open now</button>
         <button class="chip" role="radio" data-cond="date">Open on…</button>
         <button class="chip" role="radio" data-cond="when">Open when…</button>
         <button class="chip" role="radio" data-cond="capsule">Time capsule</button>
       </div>
     </div>
     <div id="w-cond-more"></div>
     <div class="field">
       <span>Seal design</span>
       <div class="seal-picker" id="w-design" role="group" aria-label="Seal design">
         ${Object.entries(SEALS)
           .map(([k, s]) => `<button class="seal-pick" data-design="${k}" aria-label="${esc(s.name)} seal" aria-pressed="false">${sealHtml(k, 36)}</button>`)
           .join("")}
       </div>
       <p class="muted small seal-means" id="w-means" role="status"></p>
     </div>
     <p class="form-msg" id="w-msg" role="alert"></p>
     <button class="btn btn-primary btn-block" id="w-send">Seal and send</button>
     <p class="center"><button class="link small" id="w-drop" hidden>delete this draft</button></p>`,
    { label: "Write a letter", onClose: () => changed && listAgain() },
  );
  const el = sheet.el;
  const state = $("#w-state", el);
  const save = () => {
    Object.assign(draft, { title: $("#w-title", el).value, text: $("#w-text", el).value, song, cond, whenKind, whenText: ownWhen, date, design });
    changed = true;
    const there = saveDraft(draft);
    const any = !!draftOf(draft.id);
    const msg = $("#w-msg", el);
    state.textContent = there && any ? "· saved on this phone" : "";
    if (!there) msg.textContent = FULL;
    else if (msg.textContent === FULL) msg.textContent = "";
    $("#w-drop", el).hidden = !any;
  };
  $("#w-title", el).addEventListener("input", save);
  $("#w-text", el).addEventListener("input", save);
  $("#w-drop", el).hidden = !id;
  $("#w-drop", el).onclick = async () => {
    if (!(await ask("Delete this draft?", { yes: "Delete it", no: "Keep it", detail: "It was never sent. It will be gone for good." }))) return;
    dropDraft(draft.id);
    changed = true;
    sheet.close();
  };

  const paintSong = () => {
    $("#w-song", el).innerHTML = song
      ? `<div class="song-attached">${songRow(song)}<button class="link small" id="w-song-rm">remove</button></div>`
      : `<button class="btn btn-quiet" id="w-song-add">+ Add a song</button>`;
    const add = $("#w-song-add", el);
    if (add)
      add.onclick = async () => {
        const s = await pickSong({ recordings: "parts" });
        if (s) {
          song = s;
          save();
          paintSong();
        }
      };
    const rm = $("#w-song-rm", el);
    if (rm)
      rm.onclick = () => {
        song = null;
        save();
        paintSong();
      };
  };
  paintSong();

  const currentSealKind = () => (cond === "when" ? (whenKind === "other" ? "miss" : whenKind) : KIND_SEAL[cond]);
  const paintDesign = () => {
    const d = design || currentSealKind();
    $$("[data-design]", el).forEach((b) => {
      b.classList.toggle("on", b.dataset.design === d);
      b.setAttribute("aria-pressed", b.dataset.design === d);
    });
    // The design is only the look: when it opens is chosen above.
    $("#w-means", el).textContent = SEALS[d].means + (d === currentSealKind() ? "" : " Only the look changes: it still opens the way you chose above.");
  };

  const paintMore = () => {
    const more = $("#w-cond-more", el);
    if (cond === "date") {
      more.innerHTML = `<label class="field"><span>Opens at midnight on</span><input type="date" id="w-date" min="${tomorrow}" value="${date > tomorrow ? date : tomorrow}" /></label>`;
      $("#w-date", more).onchange = (e) => {
        date = e.target.value;
        save();
      };
    } else if (cond === "when") {
      more.innerHTML = `
        <div class="field"><span>Open when…</span>
          <div class="chips" id="w-when" role="radiogroup" aria-label="Open when">
            ${WHEN.map((w) => `<button class="chip${whenKind === w.kind ? " on" : ""}" role="radio" aria-checked="${whenKind === w.kind}" data-when="${w.kind}">${esc(w.text)}</button>`).join("")}
            <button class="chip${whenKind === "other" ? " on" : ""}" role="radio" aria-checked="${whenKind === "other"}" data-when="other">something else</button>
          </div>
        </div>
        <label class="field" id="w-when-other" ${whenKind === "other" ? "" : "hidden"}><span>Open when…</span><input id="w-when-text" maxlength="60" placeholder="you need to laugh" value="${esc(ownWhen)}" /></label>`;
      $("#w-when-text", more).oninput = (e) => {
        ownWhen = e.target.value;
        save();
      };
      $$("[data-when]", more).forEach(
        (b) =>
          (b.onclick = () => {
            whenKind = b.dataset.when;
            $$("[data-when]", more).forEach((x) => pressed(x, x === b));
            $("#w-when-other", more).hidden = whenKind !== "other";
            paintDesign();
            save();
          }),
      );
    } else if (cond === "capsule") {
      more.innerHTML = `<p class="muted small">Sealed until ${esc(fmtLong(midnightOf(CAPSULE_DAY)))}, at midnight. ${S.p.otherHtml} can't open it before then. You can still reread your own copy.</p>`;
    } else more.innerHTML = "";
  };

  const paintCond = () => {
    $$("[data-cond]", el).forEach((x) => pressed(x, x.dataset.cond === cond));
    paintMore();
    paintDesign();
  };
  $$("[data-cond]", el).forEach(
    (b) =>
      (b.onclick = () => {
        cond = b.dataset.cond;
        paintCond();
        save();
      }),
  );
  $$("[data-design]", el).forEach(
    (b) =>
      (b.onclick = () => {
        design = b.dataset.design;
        paintDesign();
        save();
      }),
  );
  paintCond();

  $("#w-send", el).onclick = async () => {
    const msg = $("#w-msg", el);
    const text = $("#w-text", el).value.trim();
    const title = $("#w-title", el).value.trim();
    if (!text) return (msg.textContent = "The letter is still empty.");
    let opensAt = null;
    let whenText = null;
    let condition = cond === "capsule" ? "date" : cond;
    if (cond === "date") {
      const v = $("#w-date", el).value;
      if (!v || v < tomorrow) return (msg.textContent = "Pick a day from tomorrow on.");
      opensAt = midnightOf(v);
    } else if (cond === "capsule") {
      opensAt = midnightOf(CAPSULE_DAY);
    } else if (cond === "when") {
      whenText = whenKind === "other" ? $("#w-when-text", el).value.trim() : WHEN.find((w) => w.kind === whenKind).text;
      if (!whenText) return (msg.textContent = "Open when… what?");
    }
    // Offline, a send would hang and could go out twice.
    if (!navigator.onLine) return (msg.textContent = "No connection right now. Your letter is saved here; send it when you're back online.");
    const btn = $("#w-send", el);
    btn.disabled = true;
    // One id for the same words, kept until they're sent: if an answer got lost, trying again can't send them twice.
    const now = words({ title, text });
    const letterId = draft.sent && draft.sent.words === now ? draft.sent.id : doc(collection(db, "letters")).id;
    draft.sent = { id: letterId, words: now };
    save();
    state.textContent = "· sending…";
    msg.textContent = "";
    // A connection that hangs gives no answer for a long time.
    const slow = setTimeout(() => (msg.textContent = "Still sending. Your letter is saved here too."), 12000);
    const ref = doc(db, "letters", letterId);
    const put = (w) => {
      w.set(ref, meta);
      w.set(doc(db, "letters", ref.id, "body", "content"), { text, song: song ? forLetter(song) : null });
    };
    const meta = {
      from: S.user.uid,
      to: S.p.otherUid,
      title: title.slice(0, 80) || "a letter",
      condition,
      whenText,
      sealKind: cond === "capsule" ? "capsule" : currentSealKind(),
      sealDesign: design || currentSealKind(),
      opensAt: opensAt ? ts(opensAt) : null,
      createdAt: serverTimestamp(),
      openedAt: null,
      stamps: {},
      keptBy: {},
    };
    try {
      // It goes now or not at all: nothing waits in a queue and leaves later by itself.
      await runTransaction(db, async (tx) => {
        if ((await tx.get(ref)).exists()) return;
        const rec = song && song.rec;
        const uses = rec && (await readUses(tx, rec));
        if (rec && !uses) throw new Error("recording gone");
        put(tx);
        // Its recording opens with it: both or neither.
        if (rec) writeUses(tx, rec, uses, { add: { [letterUse(ref.id)]: opensAt ? ts(opensAt) : "now" } });
      });
      letterSent(ref.id, opensAt);
      // Something written since the tap stays.
      const left = draftOf(draft.id);
      if (!left || words(left) === now) dropDraft(draft.id);
      sheet.close();
      listAgain();
      toast(condition === "date" ? `Sealed until ${fmtWhen(opensAt)}` : "Sealed and sent");
    } catch (e) {
      console.warn(e);
      btn.disabled = false;
      state.textContent = "· saved on this phone";
      msg.textContent = e.message === "recording gone" ? "That song isn't there any more. Remove it or choose another one." : "It didn't send. Your letter is saved here; try again.";
    }
    clearTimeout(slow);
  };
  void until;
}

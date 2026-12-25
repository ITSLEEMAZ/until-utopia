/* Meanwhile…: one page each per month, both sealed until the 1st of the next month. */
import { S, readOpened } from "../state.js";
import { $, $$, esc, paras, isDenied, ask, toast } from "../ui.js";
import { keepPage, lateMonths } from "../drafts.js";
import { savePage, settle, pageOpen } from "../pages.js";
import { monthKey, nextMonthStart, prevMonthKey, fmtMonth, fmtShort, inWords } from "../time.js";
import { pagesSeen } from "../push.js";
import { sawMeanwhile } from "../news.js";
import { SIDE_C_START } from "../config.js";
import { db, doc, getDoc } from "../fb.js";

let saveTimer = null;
let el = null;

export function unmountMeanwhile() {
  stopListening();
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    flush && flush();
  }
  el = null;
  pageOpen(false);
}
let flush = null;
let stopListening = () => {};

export async function mountMeanwhile(container) {
  el = container;
  pageOpen(true);
  sawMeanwhile();
  const mk = monthKey();
  const reveal = nextMonthStart(mk);
  const uid = S.user.uid;
  const myRef = doc(db, "meanwhile", `${mk}_${uid}`);
  el.innerHTML = `
    <section class="meanwhile">
      <h2 class="month-title">${esc(fmtMonth(mk))}</h2>
      <p class="muted">Both pages open together on ${esc(fmtShort(reveal))}.</p>
      <div class="card page-card">
        <p class="meta">your page <span class="save-state" id="mw-state"></span></p>
        <textarea id="mw-text" class="letter-input" rows="10" placeholder="What your ${esc(fmtMonth(mk).split(" ")[0])} looked like, meanwhile…" disabled></textarea>
        <p class="small" id="mw-note" role="status" hidden></p>
      </div>
      <div class="card page-card sealed-card">
        <span class="seal" style="--seal:#8a5a3c;--size:38px" aria-hidden="true"><span>◷</span></span>
        <div>
          <p><b>${S.p.otherHtml}'s page</b></p>
          <p class="muted small">sealed · opens ${esc(inWords(reveal))}</p>
        </div>
      </div>
      <div id="mw-late"></div>
      <div id="mw-past"></div>
    </section>`;
  const ta = $("#mw-text", el);
  const state = $("#mw-state", el);
  // Until the page is really here, nothing can be written over it.
  const here = el;
  const load = async () => {
    try {
      const snap = await getDoc(myRef);
      if (snap.exists()) ta.value = snap.data().text || "";
      return true;
    } catch (e) {
      if (isDenied(e)) return true; // the server answered: my own page is only refused when there isn't one yet
      console.warn(e);
      return false;
    }
  };
  renderPast(mk);
  renderLate(mk);
  while (!(await load())) {
    if (el !== here) return;
    state.innerHTML = "";
    const note = $("#mw-note", el);
    note.innerHTML = `This page couldn't load, so it can't be written on yet. Nothing on it is lost. <button class="link">Try again</button>`;
    note.hidden = false;
    await new Promise((r) => {
      $("button", note).onclick = r;
      addEventListener("online", r, { once: true });
    });
    if (el !== here) return;
    note.hidden = true;
  }
  if (el !== here) return;
  let last = ta.value;
  const kept = keepPage(mk);
  const words = kept.get();
  const aside = keepPage(mk, true);
  const joined = (...all) => all.map((x) => x.text.trim()).filter(Boolean).join("\n\n");
  let older = (aside.get() || { text: "" }).text;
  const known = new Set([last]); // what may be replaced without losing anything
  // Written on this phone and never saved: it goes on from there, unless the page has other words since.
  if (words) {
    const how = settle(words.text, last, new Set([words.base, words.tried]));
    if (how === "mine") ta.value = words.text;
    else {
      if (how === "both") older = joined({ text: older }, words);
      if (how !== "both" || aside.set(older, last)) kept.clear();
    }
  }
  if (older) offer(older);
  ta.disabled = false;
  const later = (ms) => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flush();
    }, ms);
  };
  let turn = 0; // only the newest save counts
  let asking = false; // two different pages: nothing is saved until that's settled
  flush = async () => {
    const text = ta.value;
    if (text === last || asking) return;
    const safe = kept.set(text, last, text);
    if (!navigator.onLine) {
      state.textContent = safe ? "· saved, it goes when you're back online" : "· not saved yet, trying again";
      return;
    }
    state.textContent = "· saving…";
    const me = ++turn;
    const saving = savePage(mk, text, known, () => me !== turn);
    known.add(text);
    const slow = setTimeout(() => me === turn && failed(), 8000);
    try {
      const { how, there } = await saving;
      if (me !== turn) return;
      if (how === "mine" || how === "same") {
        last = text;
        if (ta.value === text) {
          kept.clear();
          state.textContent = "· saved";
        } else kept.set(ta.value, last);
      } else if (el !== here) return; // the words are on the phone: asked next time
      else if (ta.value !== text) later(1200);
      else if (how === "theirs") {
        const at = ta.selectionStart + Math.max(0, there.indexOf(text));
        known.add((last = there));
        ta.value = there;
        if (document.activeElement === ta) ta.setSelectionRange(at, at);
        kept.clear();
        state.textContent = "· saved";
      } else twoPages(there);
    } catch (e) {
      if (me !== turn) return;
      console.warn(e);
      failed();
    } finally {
      clearTimeout(slow);
    }
  };
  const failed = () => {
    const over = Date.now() >= reveal;
    state.textContent = over ? "· this month's pages have opened" : "· not saved yet, trying again";
    if (!over && el === here) later(8000);
  };
  if (ta.value !== last) flush();
  ta.addEventListener("input", () => {
    const safe = kept.set(ta.value, last, (kept.get() || {}).tried);
    if (asking) return (state.textContent = safe ? "· saved on this phone" : "· not saved yet");
    state.textContent = "· …";
    later(1200);
  });
  const soon = () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    flush();
  };
  ta.addEventListener("blur", soon);
  addEventListener("pagehide", soon);
  document.addEventListener("visibilitychange", soon);
  const back = () => flush();
  addEventListener("online", back);
  stopListening = () => {
    removeEventListener("pagehide", soon);
    document.removeEventListener("visibilitychange", soon);
    removeEventListener("online", back);
  };

  // The page got other words from another phone or computer while this one was open.
  function twoPages(there) {
    asking = true;
    state.textContent = "· saved on this phone";
    const note = $("#mw-note", el);
    note.innerHTML = `This page has other words now, written somewhere else. <button class="link" data-both>Put both together</button> · <button class="link" data-this>Keep only this one</button>`;
    note.hidden = false;
    const go = (text) => {
      note.hidden = true;
      asking = false;
      known.add((last = there));
      ta.value = text;
      kept.set(text, last);
      flush();
      if (after) offer(after.text);
      ta.focus();
    };
    const after = aside.get();
    $("[data-both]", note).onclick = () => go(`${there.trimEnd()}\n\n${ta.value}`.trim());
    $("[data-this]", note).onclick = async () => {
      if (await ask("Keep only this one?", { yes: "Keep this one", detail: "The words written somewhere else will be gone from this page." })) go(ta.value);
    };
  }

  function offer(text) {
    const note = $("#mw-note", el);
    note.innerHTML = `Some words you wrote on this phone aren't on this page. <button class="link" data-add>Add them</button> · <button class="link" data-no>Let them go</button>`;
    note.hidden = false;
    $("[data-add]", note).onclick = () => {
      note.hidden = true;
      ta.value = `${ta.value.trimEnd()}\n\n${text}`.trim();
      if (kept.set(ta.value, last)) aside.clear();
      flush();
    };
    $("[data-no]", note).onclick = () => {
      note.hidden = true;
      aside.clear();
    };
  }
}

/* Words that were still only on this phone when their month's pages opened. They stay until let go. */
async function renderLate(mk) {
  const here = el;
  const uid = S.user.uid;
  for (const { month, other } of lateMonths(mk)) {
    const kept = keepPage(month, other);
    const { text = "" } = kept.get() || {};
    const there = await getDoc(doc(db, "meanwhile", `${month}_${uid}`)).then((s) => (s.exists() && s.data().text) || "", () => "");
    if (!text.trim() || there.includes(text.trim())) {
      kept.clear();
      continue;
    }
    if (el !== here) return;
    const name = esc(fmtMonth(month).split(" ")[0]);
    $("#mw-late", el).insertAdjacentHTML(
      "beforeend",
      `<div class="card late-page">
        <p class="meta">your words from ${name}</p>
        <p class="muted small">They're only on this phone. They didn't reach the page before it opened.</p>
        <div class="letter-text" dir="auto">${paras(text)}</div>
        <button class="link" data-copy>Copy</button> · <button class="link" data-no>Let them go</button>
      </div>`,
    );
    const card = $$(".late-page", el).at(-1);
    $("[data-copy]", card).onclick = async () => {
      try {
        await navigator.clipboard.writeText(text);
        toast("Copied");
      } catch {
        toast("Couldn't copy. Press and hold the words instead.");
      }
    };
    $("[data-no]", card).onclick = async () => {
      if (!(await ask("Let these words go?", { yes: "Let them go", detail: "They're not kept anywhere else." }))) return;
      kept.clear();
      card.remove();
    };
  }
}

async function renderPast(mk) {
  const months = [];
  let m = prevMonthKey(mk);
  const start = SIDE_C_START.slice(0, 7);
  while (m >= start && months.length < 36) {
    months.push(m);
    m = prevMonthKey(m);
  }
  if (!months.length) return;
  const uid = S.user.uid;
  const read = async (key) => {
    try {
      const ref = doc(db, "meanwhile", key);
      const s = await (key.startsWith(months[0]) ? readOpened(ref) : getDoc(ref)); // last month's may have opened just now
      return s.exists() && (s.data().text || "").trim() ? s.data() : null;
    } catch (e) {
      if (!isDenied(e)) console.warn(e);
      return null;
    }
  };
  const out = [];
  for (const month of months) {
    const [mine, theirs] = await Promise.all([read(`${month}_${uid}`), read(`${month}_${S.p.otherUid}`)]);
    if (theirs && month === months[0]) pagesSeen(month);
    if (!mine && !theirs) continue;
    out.push(`
      <details class="fold past-month">
        <summary>${esc(fmtMonth(month))}</summary>
        ${theirs ? `<div class="page"><p class="meta">${S.p.otherHtml}</p><div class="letter-text">${paras(theirs.text)}</div></div>` : ""}
        ${mine ? `<div class="page"><p class="meta">you</p><div class="letter-text">${paras(mine.text)}</div></div>` : ""}
      </details>`);
  }
  const past = el && $("#mw-past", el);
  if (past && out.length) past.innerHTML = `<h2 class="section-title">Opened pages</h2>${out.join("")}`;
}

/* Meanwhile…: one page each per month, both sealed until the 1st of the next month. */
import { S, ts, readOpened } from "../state.js";
import { $, esc, paras, isDenied } from "../ui.js";
import { monthKey, nextMonthStart, prevMonthKey, fmtMonth, fmtShort, inWords } from "../time.js";
import { pageSaved, pagesSeen } from "../push.js";
import { sawMeanwhile } from "../news.js";
import { SIDE_C_START } from "../config.js";
import { db, doc, getDoc, setDoc, serverTimestamp } from "../fb.js";

let saveTimer = null;
let el = null;

export function unmountMeanwhile() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    flush && flush();
  }
  el = null;
}
let flush = null;

export async function mountMeanwhile(container) {
  el = container;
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
      </div>
      <div class="card page-card sealed-card">
        <span class="seal" style="--seal:#8a5a3c;--size:38px" aria-hidden="true"><span>◷</span></span>
        <div>
          <p><b>${esc(S.p.other)}'s page</b></p>
          <p class="muted small">sealed · opens ${esc(inWords(reveal))}</p>
        </div>
      </div>
      <div id="mw-past"></div>
    </section>`;
  const ta = $("#mw-text", el);
  const state = $("#mw-state", el);
  try {
    const snap = await getDoc(myRef);
    if (snap.exists()) ta.value = snap.data().text || "";
  } catch (e) {
    console.warn(e);
  }
  if (!el) return;
  ta.disabled = false;
  let last = ta.value;
  flush = async () => {
    const text = ta.value;
    if (text === last) return;
    state.textContent = "· saving…";
    try {
      await setDoc(myRef, { author: uid, month: mk, text, revealAt: ts(reveal), updatedAt: serverTimestamp() });
      last = text;
      pageSaved(mk, text, reveal);
      state.textContent = "· saved";
    } catch (e) {
      console.warn(e);
      state.textContent = Date.now() >= reveal ? "· this month's pages have opened" : "· not saved, will retry";
    }
  };
  ta.addEventListener("input", () => {
    state.textContent = "· …";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flush();
    }, 1200);
  });
  ta.addEventListener("blur", () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
      flush();
    }
  });
  renderPast(mk);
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
        ${theirs ? `<div class="page"><p class="meta">${esc(S.p.other)}</p><div class="letter-text">${paras(theirs.text)}</div></div>` : ""}
        ${mine ? `<div class="page"><p class="meta">you</p><div class="letter-text">${paras(mine.text)}</div></div>` : ""}
      </details>`);
  }
  const past = el && $("#mw-past", el);
  if (past && out.length) past.innerHTML = `<h2 class="section-title">Opened pages</h2>${out.join("")}`;
}

/* "A line a day" in Maz's admin sheet: many at once with a look before saving, the empty days, lines
   said before, moving one to another day, and taking the last change back. */
import { launchAt, serverNow, S } from "../state.js";
import { $, $$, esc, ask, toast, openSheet } from "../ui.js";
import { dayKey, addDays, fmtKey } from "../time.js";
import { saveDays, tidy, whyNot } from "../lines.js";
import { db, collection, getDocsFromServer } from "../fb.js";
import { openDay } from "./ahead.js";

const PATIENCE = 12000;
const CHUNK = 100; // days saved together
let box = null;
let changed = () => {};
let lines = null; // Map(day → text), or null while it isn't known
let undo = null; // the last change: { text, back: Map(day → text), now: Map(day → text) }
let busy = false;
let asked = 0;
let words = ""; // of a line that has passed, typed and not saved: { day, text }

const n = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
/** The first day a line can be for: today, or the day it opens. */
const first = () => [dayKey(), dayKey(launchAt())].sort().at(-1);
const seenAlready = (day) => day <= dayKey() && serverNow() >= launchAt();
/** Said the same way, whatever the capitals and commas. */
const same = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() || text;

export const linesUnsaved = () => !!box && box.isConnected && (!!$("#a-lines", box).value.trim() || !!words);

/** `onChange`: after anything here was saved. */
export function mountLines(el, onChange) {
  box = el;
  changed = onChange;
  lines = null;
  undo = null;
  busy = false;
  words = "";
  el.innerHTML = `
    <div id="a-cover" role="status"><p class="muted small">…</p></div>
    <p class="banner ll-undo" id="a-undo" role="status" hidden></p>
    <label class="field"><span>First day</span><input type="date" id="a-start" /></label>
    <label class="field"><span>One line per day, one per row</span><textarea id="a-lines" rows="8" placeholder="you'd have liked the sky tonight"></textarea></label>
    <div role="radiogroup" aria-label="Days that already have a line" class="chips ll-how">
      <button class="chip on" role="radio" aria-checked="true" data-how="fill">Only empty days</button>
      <button class="chip" role="radio" aria-checked="false" data-how="over">Day after day</button>
    </div>
    <p class="muted small" id="a-preview" aria-live="polite"></p>
    <div class="admin-list ll-list" id="a-look"></div>
    <p class="form-msg" id="a-lines-msg" role="alert"></p>
    <button class="btn btn-primary" id="a-lines-save">Save these lines</button>
    <details class="fold"><summary>All lines</summary><div id="a-list" class="admin-list"></div></details>`;
  $("#a-lines", el).addEventListener("input", look);
  $("#a-start", el).addEventListener("input", look);
  $$("[data-how]", el).forEach(
    (b) =>
      (b.onclick = () => {
        $$("[data-how]", el).forEach((x) => (x.classList.toggle("on", x === b), x.setAttribute("aria-checked", x === b)));
        look();
      }),
  );
  $("#a-lines-save", el).onclick = saveMany;
  $("#a-list", el).addEventListener("click", (e) => {
    const b = e.target.closest("[data-do]");
    if (b && !busy) acts[b.dataset.do](b.closest("[data-day]").dataset.day);
  });
  loadLines();
}

/** From the server: without it, an empty day can't be told from one that couldn't be read. */
export async function loadLines() {
  if (!box || !box.isConnected) return;
  const id = ++asked;
  let got = null;
  try {
    const snap = await Promise.race([getDocsFromServer(collection(db, "lines")), new Promise((_, no) => setTimeout(() => no(new Error("no answer")), PATIENCE))]);
    got = new Map(snap.docs.map((d) => [d.id, d.data().text || ""]).sort(([a], [b]) => (a < b ? -1 : 1)));
  } catch (e) {
    console.warn("lines", e);
  }
  if (id !== asked || !box.isConnected) return;
  // Read before, and not this time: what was read stays. Saving checks each day again anyway.
  if (got || !lines) lines = got;
  paint();
}

/* ---------------- what's there ---------------- */

/** Empty days between the first one and the last line: [[from, to]]. */
function gaps() {
  const last = [...lines.keys()].sort().at(-1) || "";
  const out = [];
  for (let d = first(); d < last; d = addDays(d, 1)) {
    if (lines.has(d)) continue;
    const g = out.at(-1);
    if (g && addDays(g[1], 1) === d) g[1] = d;
    else out.push([d, d]);
  }
  return out;
}
const nextEmpty = (from) => {
  let d = from;
  while (lines.has(d)) d = addDays(d, 1);
  return d;
};
/** Map(what it says → its days). */
function byWords() {
  const map = new Map();
  for (const [day, text] of lines) (map.get(same(text)) || map.set(same(text), []).get(same(text))).push(day);
  return map;
}

function paint() {
  const cover = $("#a-cover", box);
  if (!cover) return;
  if (!lines) {
    cover.innerHTML = `<p class="banner">The lines couldn't load, so none can be saved yet. <button class="link">Try again</button></p>`;
    $("button", cover).onclick = loadLines;
    look();
    return;
  }
  const from = first();
  const to = nextEmpty(from);
  const row = Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
  const holes = gaps();
  cover.innerHTML = `
    <p class="small">${row ? `${n(row, "day")} in a row, ${esc(fmtKey(from))} to ${esc(fmtKey(addDays(to, -1)))}. The next empty day is ${esc(fmtKey(to))}.` : `No line yet for ${esc(fmtKey(from))}.`}</p>
    ${
      holes.length
        ? `<p class="muted small">Empty days with lines after them. Tap one to begin there:</p><div class="chips chips-small">${holes
            .slice(0, 12)
            .map(([a, b]) => `<button class="chip" data-gap="${a}">${esc(fmtKey(a))}${a === b ? "" : ` to ${esc(fmtKey(b))}`}</button>`)
            .join("")}</div>${holes.length > 12 ? `<p class="muted small">and ${holes.length - 12} more later on</p>` : ""}`
        : ""
    }`;
  $$("[data-gap]", cover).forEach(
    (b) =>
      (b.onclick = () => {
        $("#a-start", box).value = b.dataset.gap;
        look();
        $("#a-lines", box).focus();
      }),
  );
  const start = $("#a-start", box);
  start.min = from;
  if (!start.value || start.value < from) start.value = to;
  paintUndo();
  look();
  paintList();
}

function paintList() {
  const twins = byWords();
  const today = dayKey();
  const rowHtml = ([day, text]) => {
    const others = twins.get(same(text)).filter((d) => d !== day);
    return `<div class="admin-line" data-day="${day}">
      <small>${esc(fmtKey(day))}${day === today ? " · today" : ""}${others.length ? ` · also on ${esc(fmtKey(others[0]))}${others.length > 1 ? ` and ${others.length - 1} more` : ""}` : ""}</small>
      <span>${esc(text)}</span>
      <span class="admin-line-actions"><button class="link small" data-do="edit" aria-label="Edit the line for ${esc(fmtKey(day))}">edit</button>${day >= today ? `<button class="link small" data-do="move" aria-label="Move the line for ${esc(fmtKey(day))}">move</button>` : ""}<button class="link small" data-do="del" aria-label="Delete the line for ${esc(fmtKey(day))}">delete</button></span>
    </div>`;
  };
  const all = [...lines];
  const past = all.filter(([d]) => d < today).reverse();
  const was = $("#a-list details", box);
  $("#a-list", box).innerHTML = all.length
    ? all
        .filter(([d]) => d >= today)
        .map(rowHtml)
        .join("") + (past.length ? `<details class="fold"${was && was.open ? " open" : ""}><summary>Days that have passed</summary>${past.map(rowHtml).join("")}</details>` : "")
    : `<p class="muted small">None yet.</p>`;
}

/* ---------------- many at once ---------------- */

const how = () => $('[data-how][aria-checked="true"]', box).dataset.how;
const typed = () =>
  $("#a-lines", box)
    .value.split("\n")
    .map(tidy)
    .filter(Boolean);

/** Each line with its day: [{ day, text, was, twin }]. */
function plan() {
  const start = $("#a-start", box).value;
  if (!start || !lines) return [];
  const twins = byWords();
  const mine = new Map();
  let d = start;
  return typed().map((text) => {
    if (how() === "fill") d = nextEmpty(d);
    const day = d;
    d = addDays(d, 1);
    const key = same(text);
    const there = (twins.get(key) || []).filter((x) => x !== day || lines.get(x) !== text);
    const twin = mine.get(key) || there[0] || "";
    if (!mine.has(key)) mine.set(key, day);
    return { day, text, was: lines.get(day) || "", twin };
  });
}

function look() {
  const el = $("#a-look", box);
  if (!el) return;
  const p = plan();
  const start = $("#a-start", box).value;
  const early = !!start && start < first();
  const over = p.filter((x) => x.was).length;
  const twice = p.filter((x) => x.twin).length;
  const say = $("#a-preview", box);
  if (!typed().length) say.textContent = "";
  else if (!lines) say.textContent = `${n(typed().length, "line")}. The days show once the saved ones have loaded.`;
  else if (!start) say.textContent = "Choose the first day.";
  else if (early) say.textContent = `Choose ${fmtKey(first())} or later.`;
  else say.textContent = [`${n(p.length, "line")}, ${fmtKey(p[0].day)} to ${fmtKey(p.at(-1).day)}`, over && `${over} ${over === 1 ? "takes" : "take"} the place of one that's there`, twice && `${twice} said before`].filter(Boolean).join(" · ");
  el.innerHTML = early
    ? ""
    : p
        .map(
          (x) => `<div class="admin-line ll-row"><small>${esc(fmtKey(x.day))}${x.twin ? ` · <b>the same as ${esc(fmtKey(x.twin))}</b>` : ""}</small><span>${esc(x.text)}</span>${x.was ? `<small class="ll-was">instead of “<bdi>${esc(x.was)}</bdi>”</small>` : ""}</div>`,
        )
        .join("");
  $("#a-lines-save", box).disabled = busy || !p.length || early;
}

async function saveMany() {
  const p = plan();
  if (busy || !p.length) return;
  const over = p.filter((x) => x.was && x.was !== x.text).length;
  const twice = p.filter((x) => x.twin).length;
  const now = p.some((x) => seenAlready(x.day));
  if (over || twice || now) {
    const detail = [now && `One is for today: ${S.p.other} sees it right away.`, over && `${n(over, "line")} that ${over === 1 ? "is" : "are"} there now ${over === 1 ? "goes" : "go"} away.`, twice && `${n(twice, "line")} ${twice === 1 ? "says" : "say"} the same as another day.`].filter(Boolean);
    if (!(await ask(`Save ${n(p.length, "line")}?`, { yes: "Save", detail })) || busy) return;
  }
  const msg = $("#a-lines-msg", box);
  const here = box;
  busy = true;
  msg.textContent = "";
  look();
  const back = new Map();
  const put = new Map();
  let failed = null;
  let left = p;
  try {
    while (left.length) {
      const part = left.slice(0, CHUNK);
      if (p.length > CHUNK) $("#a-lines-save", box).textContent = `Saving ${p.length - left.length + part.length} of ${p.length}…`;
      await saveDays(new Map(part.map((x) => [x.day, x.text])), new Map(part.map((x) => [x.day, x.was])));
      for (const x of part) {
        back.set(x.day, x.was);
        put.set(x.day, x.text);
        lines.set(x.day, x.text);
      }
      left = left.slice(CHUNK);
    }
  } catch (e) {
    console.warn("lines", e);
    failed = e;
  }
  busy = false;
  if (box !== here || !here.isConnected) return;
  $("#a-lines-save", box).textContent = "Save these lines";
  // Only what isn't saved stays in the box, so saving again can't put anything in twice.
  $("#a-lines", box).value = left.map((x) => x.text).join("\n");
  $("#a-start", box).value = left.length ? left[0].day : "";
  if (put.size) undo = { text: `${n(put.size, "line")} saved`, back, now: put };
  if (failed) {
    msg.textContent = `${put.size ? `${n(put.size, "line")} saved, ${left.length} not. ` : ""}${failed.changed ? "Something was changed on another device meanwhile. Look at the days again, then save." : whyNot(failed)}`;
    await loadLines();
  } else {
    toast(`${n(put.size, "line")} saved`);
    paint();
  }
  if (put.size) changed();
}

/* ---------------- one of them ---------------- */

/** Save, remember how to take it back, and draw. Throws nothing: says it. */
async function put(changes, text) {
  if (busy) return false;
  const was = new Map([...changes.keys()].map((d) => [d, lines.get(d) || ""]));
  busy = true;
  look();
  try {
    await saveDays(changes, was);
    for (const [d, t] of changes) t ? lines.set(d, t) : lines.delete(d);
    lines = new Map([...lines].sort(([a], [b]) => (a < b ? -1 : 1)));
    undo = { text, back: was, now: changes };
    toast(text);
    return true;
  } catch (e) {
    console.warn("lines", e);
    toast(e.changed ? "It was changed on another device meanwhile. Look again." : whyNot(e));
    if (e.changed || e.message === "no answer") loadLines();
    return false;
  } finally {
    busy = false;
    if (box.isConnected && lines) paint();
    changed();
  }
}

function paintUndo() {
  const el = $("#a-undo", box);
  el.hidden = !undo;
  if (!undo) return;
  el.innerHTML = `${esc(undo.text)}. <button class="link">Undo</button>`;
  $("button", el).onclick = takeBack;
}
async function takeBack() {
  const u = undo;
  if (busy || !u) return;
  busy = true;
  try {
    const all = [...u.back];
    for (let i = 0; i < all.length; i += CHUNK) {
      const part = new Map(all.slice(i, i + CHUNK));
      await saveDays(part, u.now);
      for (const d of part.keys()) u.back.delete(d);
    }
    undo = null;
    toast("As it was before");
  } catch (e) {
    console.warn("lines", e);
    // What a newer change has touched is left alone.
    if (e.changed) undo = null;
    toast(e.changed ? "It has been changed since, so it stays." : whyNot(e));
  }
  busy = false;
  await loadLines();
  changed();
}

const acts = {
  edit: (day) => (day >= first() ? openDay(day) : pastSheet(day)),
  move: moveSheet,
  async del(day) {
    // It can be taken back, so it's only asked when she has it already.
    if (seenAlready(day) && !(await ask(`Delete the line for ${fmtKey(day)}?`, { yes: "Delete", detail: `${S.p.other} can see this one already. It goes for ${S.p.other} too.` }))) return;
    put(new Map([[day, ""]]), `The line for ${fmtKey(day)} is gone`);
  },
};

function pastSheet(day) {
  const s = openSheet(
    `<h3 class="sheet-title">The line for ${esc(fmtKey(day))}</h3>
     <p class="muted small">${seenAlready(day) ? `${S.p.otherHtml} has this one already. A change shows there too.` : "This day comes before it opens, so it never shows."}</p>
     <label class="field"><span class="sr-only">The line</span><textarea rows="3" data-past></textarea></label>
     <button class="btn btn-primary btn-block" data-ok>Save the line</button>`,
    { label: `The line for ${fmtKey(day)}` },
  );
  const t = $("[data-past]", s.el);
  t.value = words && words.day === day ? words.text : lines.get(day);
  t.oninput = () => (words = tidy(t.value) === lines.get(day) ? "" : { day, text: t.value });
  $("[data-ok]", s.el).onclick = async () => {
    const text = tidy(t.value);
    if (!text) return t.focus();
    if (text !== lines.get(day) && !(await put(new Map([[day, text]]), `The line for ${fmtKey(day)} is changed`))) return;
    words = "";
    s.close();
  };
}

function moveSheet(day) {
  const text = lines.get(day);
  const s = openSheet(
    `<h3 class="sheet-title">Move the line for ${esc(fmtKey(day))}</h3>
     <p class="ll-text"><bdi>${esc(text)}</bdi></p>
     <label class="field"><span>To</span><input type="date" data-to min="${first()}" value="${nextEmpty(first())}" /></label>
     <p class="muted small" data-there aria-live="polite"></p>
     <button class="btn btn-primary btn-block" data-ok>Move it</button>`,
    { label: `Move the line for ${fmtKey(day)}` },
  );
  const to = $("[data-to]", s.el);
  const ok = $("[data-ok]", s.el);
  const say = () => {
    const there = lines.get(to.value);
    const wrong = !to.value || to.value < first() || to.value === day;
    $("[data-there]", s.el).textContent = to.value === day ? "That's where it is now." : wrong ? `Choose ${fmtKey(first())} or later.` : there ? `That day has “${there}”. The two change places.` : "That day is empty.";
    ok.textContent = there && !wrong ? "Swap them" : "Move it";
    ok.disabled = wrong;
  };
  to.oninput = say;
  say();
  ok.onclick = async () => {
    const day2 = to.value;
    if ([day, day2].some(seenAlready) && !(await ask("Change today?", { yes: "Change it", detail: `${S.p.other} sees the line for today right away.` }))) return;
    ok.disabled = true;
    const there = lines.get(day2) || "";
    if (await put(new Map([[day2, text], [day, there]]), there ? `${fmtKey(day)} and ${fmtKey(day2)} have changed places` : `Moved to ${fmtKey(day2)}`)) s.close();
    else ok.disabled = false;
  };
}

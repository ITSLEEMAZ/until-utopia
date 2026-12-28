/* Drawings on the screen: the board to draw one on, watching one draw itself, and the way to them from
   the countdown, from Home and from Our sky. What they are is in ../shapes.js and ../ink.js. */
import { S, launchAt, serverNow, emit } from "../state.js";
import { $, $$, esc, ask, toast, buzz, openSheet, reduceMotion, isDenied, rng, store } from "../ui.js";
import { dayKey, fmtKey, addDays } from "../time.js";
import { cleanNote } from "./doornote.js";
import { INKS, PENS, MAX_ART, pack, unpack, simpler, lineHtml, linesHtml, play } from "../ink.js";
import {
  early, MAX_TEXT, hangAt, upNow, skyTime, nights, theirs, recentTheirs, mineToday, followRecent, isJoined, wasShown, markShown, markJoined, loadJoined, mine, save, remove,
} from "../shapes.js";

const signed = (s, cls = "") =>
  `${s.text
    .split("\n")
    .filter(Boolean)
    .map((r) => `<p>${esc(r)}</p>`)
    .join("")}<p class="${cls || "door-from"}">— ${S.p.htmlOf(s.by)}</p>`;
/** The note of one that was watched, for the countdown. */
export const shapeNote = (s) => (s && s.text ? signed(s) : "");

/* ---------------- a night over everything ---------------- */

const LAST = 60000; // the last minute belongs to the countdown

function backdrop() {
  const r = rng("night");
  let html = "";
  for (let i = 0; i < 110; i++) html += `<circle cx="${(r() * 100).toFixed(1)}" cy="${(r() * 200).toFixed(1)}" r="${(0.12 + r() * 0.24).toFixed(2)}" opacity="${(0.25 + r() * 0.5).toFixed(2)}"/>`;
  return `<svg class="night-back" viewBox="0 0 100 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${html}</svg>`;
}

let night = null; // the sky that's open now
export const closeNight = () => night && night.close();
export const nightOpen = () => !!night;

/** The empty sky. `leave`: called on the way out; `onEscape` instead of closing. */
function openSky(label, { leave = () => {}, onEscape = null } = {}) {
  closeNight();
  const last = document.activeElement;
  const el = document.createElement("div");
  el.className = "night";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", label);
  document.body.append(el);
  document.body.classList.add("has-night");
  const entry = {
    el,
    close() {
      if (night !== entry) return;
      night = null;
      removeEventListener("keydown", keys, true);
      el.remove();
      document.body.classList.remove("has-night");
      if (last && last.isConnected && last.focus) last.focus({ preventScroll: true });
      leave();
    },
  };
  night = entry;
  const keys = (e) => {
    if (e.key === "Escape") {
      e.stopImmediatePropagation();
      return onEscape ? onEscape() : entry.close();
    }
    if (e.key !== "Tab") return;
    // Tab stays in the sky.
    e.stopImmediatePropagation();
    e.preventDefault();
    const all = $$("button", el).filter((b) => !b.hidden && !b.disabled);
    const i = all.indexOf(document.activeElement);
    (all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length] || all[0])?.focus();
  };
  addEventListener("keydown", keys, true);
  return entry;
}

/* A finger or a mouse on `el`, as places in the sky of 100 by 140 that `sky` shows.
   A finger is followed by its touches: a browser takes the pointer away when it thinks of scrolling.
   Holding them back also stops the page from moving, and Safari from going back, under it. */
function follow(el, sky, { down, move = () => {}, up = () => {} }) {
  const where = (e) => {
    // The 100 by 140 sits in the middle of whatever room there is.
    const r = sky.getBoundingClientRect();
    const k = Math.min(r.width / 100, r.height / 140) || 1;
    return { x: (e.clientX - r.left - (r.width - 100 * k) / 2) / k, y: (e.clientY - r.top - (r.height - 140 * k) / 2) / k };
  };
  let one = null; // the first finger; others are ignored
  let mouse = false;
  const button = (e) => e.target.closest && e.target.closest("button");
  const mineOf = (e) => [...e.changedTouches].find((t) => t.identifier === one);
  const ends = (e) => {
    if (one === null || !mineOf(e)) return;
    one = null;
    up();
  };
  const isMouse = (e) => e.pointerType !== "touch" && one === null && e.isPrimary;
  const on = {
    touchstart(e) {
      if (button(e)) return;
      if (e.cancelable) e.preventDefault();
      if (one !== null) {
        if ([...e.touches].some((t) => t.identifier === one)) return;
        up();
      }
      one = e.changedTouches[0].identifier;
      down(where(e.changedTouches[0]));
    },
    touchmove(e) {
      if (one === null) return;
      if (e.cancelable) e.preventDefault();
      if (mineOf(e)) move(where(mineOf(e)));
    },
    touchend: ends,
    touchcancel: ends,
    pointerdown(e) {
      if (!isMouse(e) || button(e) || e.button) return;
      mouse = true;
      down(where(e));
    },
    pointermove(e) {
      if (mouse && isMouse(e)) for (const x of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) move(where(x));
    },
    pointerup: () => mouse && ((mouse = false), up()),
    pointercancel: () => mouse && ((mouse = false), up()),
  };
  for (const [k, fn] of Object.entries(on)) el.addEventListener(k, fn, { passive: false });
}

/* ---------------- watching one ---------------- */

/** Puts the sky over everything; touching it lets the drawing draw itself. `trying`: my own, nothing is
    remembered. `now`: it begins without waiting for the touch. */
export function openNight(shape, { trying = false, now = false, others = () => [], onClose = () => {} } = {}) {
  let stop = () => {};
  let timer;
  const entry = openSky("The night sky", {
    leave() {
      clearInterval(timer);
      stop();
      onClose();
    },
  });
  if (!trying && skyTime()) timer = setInterval(() => launchAt() - serverNow() < LAST && entry.close(), 1000);
  const { el } = entry;
  const own = shape.by === S.user.uid;
  el.innerHTML = `
    ${backdrop()}
    <p class="night-title hand" id="nt-title"></p>
    <svg class="night-sky" id="nt-sky" viewBox="0 0 100 140" aria-hidden="true"><g id="nt-ink"></g><circle class="night-ring" id="nt-ring" r="4.4" /></svg>
    <div class="night-note hand" id="nt-note" tabindex="-1" hidden></div>
    <p class="sr-only" id="nt-say" role="status"></p>
    <div class="night-foot">
      <button class="night-btn" id="nt-play">touch the sky</button>
      <button class="night-btn" id="nt-more" hidden>another one</button>
      <button class="night-btn" id="nt-close"></button>
    </div>`;
  const ink = $("#nt-ink", el);
  const ring = $("#nt-ring", el);
  const title = $("#nt-title", el);
  const note = $("#nt-note", el);
  const more = $("#nt-more", el);
  const begin = $("#nt-play", el);
  let state = "waits"; // → "plays" → "whole"

  const show = (s) => {
    stop();
    shape = s;
    state = "waits";
    ink.innerHTML = "";
    title.textContent = trying || own ? "" : `${S.p.other} drew you something up here`;
    note.hidden = more.hidden = true;
    begin.hidden = false;
    begin.textContent = "touch the sky";
    $("#nt-close", el).textContent = trying ? "back" : "not now";
    const first = s.lines[0].p[0];
    ring.setAttribute("cx", first.x);
    ring.setAttribute("cy", first.y);
    ring.removeAttribute("hidden");
    if (!trying) markShown(s);
  };
  const whole = () => {
    state = "whole";
    if (!el.isConnected) return;
    if (!trying) markJoined(shape);
    buzz(20);
    begin.hidden = false;
    begin.textContent = "again";
    $("#nt-close", el).textContent = trying ? "back" : "go on";
    const next = trying ? [] : others(shape);
    more.hidden = !next.length;
    more.onclick = () => (show(next[0]), start());
    note.innerHTML = trying && !shape.text ? "" : signed(shape, "night-from");
    note.hidden = false;
    $("#nt-say", el).textContent = "the drawing is whole";
  };
  const start = () => {
    if (state === "plays") return;
    state = "plays";
    buzz(10);
    ring.setAttribute("hidden", "");
    title.textContent = "";
    note.hidden = begin.hidden = more.hidden = true;
    ink.innerHTML = "";
    if (document.activeElement === document.body) $("#nt-close", el).focus({ preventScroll: true });
    if (!reduceMotion()) return void (stop = play(ink, shape.lines, whole));
    ink.innerHTML = linesHtml(shape.lines);
    whole();
  };
  follow(el, $("#nt-sky", el), { down: () => state === "waits" && start() });
  begin.onclick = start;
  $("#nt-close", el).onclick = entry.close;
  show(shape);
  if (now) start();
  setTimeout(() => (begin.hidden ? $("#nt-close", el) : begin)?.focus({ preventScroll: true }), 40);
  return entry;
}

/* ---------------- the board ---------------- */

/* What isn't sent yet stays on this phone: { art, text }. */
const DRAFT = () => "sky-draft:" + S.user.uid;
const draft = () => {
  const d = store.get(DRAFT(), null) || {};
  return { lines: unpack(d.art), text: String(d.text || "") };
};
const keepDraft = (lines, text) => store.set(DRAFT(), lines.length || text ? { art: pack(lines), text } : null);

let ink = 0; // the light and the pen last used
let pen = 1;

/** Draws. `done(lines)` when they say so; `changed(lines)` after every line. */
function openBoard(lines, { changed = () => {}, done }) {
  lines = [...lines];
  let before = null; // what "clear" took away, for "undo"
  let size = pack(lines).length;
  const entry = openSky("Draw in the sky", { leave: () => emit("shapes") }); // the way back says what is waiting
  const { el } = entry;
  el.classList.add("board");
  el.innerHTML = `
    ${backdrop()}
    <p class="night-title hand" id="bd-say" role="status"></p>
    <svg class="night-sky board-sky" id="bd-sky" viewBox="0 0 100 140" role="img" aria-label="The sky. Draw with a finger."><rect class="board-edge" x=".3" y=".3" width="99.4" height="139.4" rx="2"/><g id="bd-ink"></g><g id="bd-now"></g></svg>
    <div class="board-tools">
      <div class="board-set" role="radiogroup" aria-label="Light">${INKS.map(([c, name], i) => `<button class="ink-btn" role="radio" data-ink="${i}" aria-label="${name}"><i style="--c:${c}"></i></button>`).join("")}</div>
      <div class="board-set" role="radiogroup" aria-label="Line">${PENS.map(([w, name], i) => `<button class="ink-btn" role="radio" data-pen="${i}" aria-label="${name}"><i class="pen-${i}"></i></button>`).join("")}</div>
    </div>
    <div class="night-foot board-foot">
      <button class="night-btn" id="bd-close">not now</button>
      <button class="night-btn" id="bd-undo">undo</button>
      <button class="night-btn" id="bd-clear">clear</button>
      <button class="night-btn night-main" id="bd-done">done</button>
    </div>`;
  const drawn = $("#bd-ink", el);
  const fresh = $("#bd-now", el);
  const say = (t) => ($("#bd-say", el).textContent = t);
  const paint = () => {
    drawn.innerHTML = linesHtml(lines);
    $("#bd-undo", el).disabled = !lines.length && !before;
    $("#bd-clear", el).disabled = $("#bd-done", el).disabled = !lines.length;
    say(lines.length ? "" : "draw with your finger");
    changed(lines);
  };
  const tools = () => {
    $$("[data-ink]", el).forEach((b, i) => (b.setAttribute("aria-checked", i === ink), (b.tabIndex = i === ink ? 0 : -1)));
    $$("[data-pen]", el).forEach((b, i) => (b.setAttribute("aria-checked", i === pen), (b.tabIndex = i === pen ? 0 : -1)));
  };
  $$("[data-ink]", el).forEach((b, i) => (b.onclick = () => ((ink = i), tools())));
  $$("[data-pen]", el).forEach((b, i) => (b.onclick = () => ((pen = i), tools())));

  let line = null;
  let at = performance.now(); // of the last point
  const point = ({ x, y }) => {
    const t = performance.now();
    const p = { x: Math.max(0, Math.min(100, x)), y: Math.max(0, Math.min(140, y)), t: t - at };
    const last = line.p.at(-1);
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 0.35) return;
    at = t;
    line.p.push(p);
    fresh.innerHTML = lineHtml(line);
  };
  follow(el, $("#bd-sky", el), {
    down(p) {
      if (p.x < -4 || p.x > 104 || p.y < -4 || p.y > 144) return; // beside the sky
      line = { c: ink, w: pen, p: [] };
      say("");
      point(p);
    },
    move: (p) => line && point(p),
    up() {
      if (!line) return;
      const it = { ...line, p: simpler(line.p) };
      line = null;
      at = performance.now();
      fresh.innerHTML = "";
      const more = pack([it]).length + 1;
      if (size + more > MAX_ART) return say("that's as much as this sky can hold");
      size += more;
      before = null;
      lines.push(it);
      paint();
    },
  });
  $("#bd-undo", el).onclick = () => {
    if (before) (lines = before), (before = null);
    else lines.pop();
    size = pack(lines).length;
    paint();
  };
  $("#bd-clear", el).onclick = () => {
    before = lines;
    lines = [];
    size = 0;
    paint();
  };
  $("#bd-close", el).onclick = entry.close;
  $("#bd-done", el).onclick = () => {
    const all = lines;
    entry.close();
    done(all);
  };
  paint();
  tools();
  setTimeout(() => $("#bd-close", el)?.focus({ preventScroll: true }), 40);
}

const picture = (lines, cls = "") => `<svg class="shape-pic ${cls}" viewBox="0 0 100 140" aria-hidden="true">${linesHtml(lines)}</svg>`;
const nightName = (day) => (day === addDays(dayKey(), 1) ? `tonight at midnight (${fmtKey(day)})` : `at midnight on ${fmtKey(day)}`);

/** The board, then where it goes. `was`: one of mine to change (only while it waits). `free()`: the nights
    without one, before it opens. `sent()` after it's saved. */
export function drawOne({ was = null, free = () => [], sent = () => {} } = {}) {
  const start = was ? { lines: was.lines, text: was.text } : draft();
  let { lines, text } = start;
  const keep = () => !was && keepDraft(lines, text);
  const board = (then) =>
    openBoard(lines, {
      changed: (all) => ((lines = [...all]), keep()),
      done: (all) => ((lines = all), then()),
    });
  const sheet = () => {
    const early = skyTime();
    const s = openSheet(
      `<h3 class="sheet-title">For ${S.p.otherHtml}</h3>
       ${picture(lines, "shape-big")}
       <div class="chips chips-small shape-acts"><button class="chip" id="dr-more">keep drawing</button><button class="chip" id="dr-try">watch it</button></div>
       ${early ? `<label class="field"><span>It opens</span><select id="dr-day"></select></label>` : `<p class="muted small shape-when">It goes up in our sky now. One a day from each of you.</p>`}
       ${S.p.isMaz ? `<label class="field"><span>Your line (you can leave it empty)</span><textarea id="dr-text" class="letter-input" rows="2" maxlength="${MAX_TEXT}">${esc(text)}</textarea></label>` : ""}
       <p class="form-msg" id="dr-msg" role="alert"></p>
       <div class="row-actions"><button class="btn btn-primary" id="dr-save">${was ? "Save the change" : early ? "Leave it there" : "Send it up"}</button></div>`,
      { label: `A drawing for ${S.p.other}` },
    );
    const msg = $("#dr-msg", s.el);
    const pick = $("#dr-day", s.el);
    // A night that has come is no longer one to choose.
    const paintDays = (want) => {
      const days = [...(was ? [was.day] : []), ...free()].filter((d) => d > dayKey()).sort();
      pick.innerHTML = days.map((d) => `<option value="${d}">${esc(nightName(d))}</option>`).join("");
      if (days.includes(want)) pick.value = want;
      return days.length;
    };
    if (pick && !paintDays(was && was.day)) msg.textContent = "Every night until it opens has one. This one is kept here for after.";
    const box = $("#dr-text", s.el);
    if (box) box.oninput = () => ((text = box.value), keep());
    const words = () => (S.p.isMaz ? cleanNote(text) : "");
    $("#dr-more", s.el).onclick = () => {
      s.close();
      board(sheet);
    };
    $("#dr-try", s.el).onclick = () => openNight({ id: "", key: "", by: S.user.uid, lines, text: words() }, { trying: true, now: true });
    const go = $("#dr-save", s.el);
    go.onclick = async () => {
      msg.textContent = "";
      if (go.disabled) return;
      if (!navigator.onLine) return void (msg.textContent = "No connection right now. It's kept here for when you're back online.");
      if (early !== skyTime()) return s.close(), sheet(); // it opened meanwhile
      const day = pick ? pick.value : dayKey();
      const come = () => (msg.textContent = !pick ? "That didn't work. Try again in a moment." : paintDays() ? "That night has come. Pick another one." : "It opens too soon for a new one. This one is kept here for after.");
      if (pick && day <= dayKey()) return void come();
      go.disabled = true;
      try {
        const how = await Promise.race([save({ day, lines, text: words() }, was && was.day), new Promise((_, no) => setTimeout(() => no(new Error("no answer")), 20000))]);
        if (how === "taken") return void (msg.textContent = pick ? "There's already one for that night. Pick another one." : "There's already one from you today. This one is kept here for tomorrow.");
        if (!was) keepDraft([], "");
        toast(pick ? `It's up there for ${fmtKey(day)}` : `It's up there now, for ${S.p.other}`);
        s.close();
        sent();
      } catch (e) {
        console.warn("shapes", e);
        if (isDenied(e)) come();
        else msg.textContent = "That didn't save. Try again.";
      } finally {
        go.disabled = false;
      }
    };
  };
  board(sheet);
}

/* ---------------- my own ---------------- */

const FEW = 12;
/** In the admin sheet and in a sheet of its own: the ones I drew, and a way to draw. */
export function mountShapes(el, { changed = () => {} } = {}) {
  let list = null;
  let all = false;
  const load = async () => {
    try {
      list = await mine();
    } catch (e) {
      console.warn("shapes", e);
      list = null;
    }
    if (el.isConnected) paint();
    return list;
  };
  const again = async () => changed((await load()) || []);
  const free = () => nights().filter((d) => !(list || []).some((s) => s.day === d));
  function paint() {
    if (!list) {
      el.innerHTML = `<p class="muted small">These couldn't load just now. <button class="link">Try again</button></p>`;
      $("button", el).onclick = load;
      return;
    }
    const today = dayKey();
    const early = skyTime();
    const can = early ? free().length > 0 : !list.some((s) => s.day === today);
    const shown = early ? list : [...list].reverse().slice(0, all ? list.length : FEW);
    el.innerHTML = `
      <p class="muted small">${
        early
          ? `Draw something with your finger${S.p.isMaz ? ", and leave a line with it" : ""}. On its night ${S.p.otherHtml} touches the sky and it draws itself, the way you drew it. One for each night until it opens${nights().length ? "" : ", and the last one has begun"}. After that, one on any day you like.`
          : `Draw something with your finger. ${S.p.otherHtml} touches the sky and it draws itself, the way you drew it. One a day, and they all stay in <a class="link" href="#/sky" data-close>Our sky</a>.`
      }</p>
      ${can ? `<button class="btn btn-quiet" data-new>${draft().lines.length ? "Go on with your drawing" : "Draw something"}</button>` : ""}
      ${shown
        .map((s) => {
          const waits = early && s.day > today;
          return `<div class="shape-row">${picture(s.lines)}<div><b>${esc(fmtKey(s.day))}</b>${s.text ? `<small class="muted"><bdi>${esc(s.text)}</bdi></small>` : ""}
            <span class="line-actions">${waits ? `<button class="link small" data-edit="${s.day}">change</button>` : ""}<button class="link small" data-try="${s.day}">watch it</button>${waits || !early ? `<button class="link small" data-gone="${s.day}">${early ? "remove" : "take it down"}</button>` : ""}</span></div></div>`;
        })
        .join("")}
      ${shown.length < list.length ? `<button class="link small" data-all>show all ${list.length}</button>` : ""}`;
    const get = (d) => list.find((s) => s.day === d);
    const b = $("[data-new]", el);
    if (b) b.onclick = () => drawOne({ free, sent: again });
    if ($("[data-all]", el)) $("[data-all]", el).onclick = () => ((all = true), paint());
    $$("[data-edit]", el).forEach((x) => (x.onclick = () => drawOne({ free, sent: again, was: get(x.dataset.edit) })));
    $$("[data-try]", el).forEach((x) => (x.onclick = () => openNight(get(x.dataset.try), { trying: true, now: true })));
    $$("[data-gone]", el).forEach(
      (x) =>
        (x.onclick = async () => {
          if (!(await ask(early ? "Remove this one?" : "Take this one down?", { yes: early ? "Remove" : "Take it down", detail: early ? "" : "It leaves our sky, for both of you." }))) return;
          if (!navigator.onLine) return toast("No connection right now. Try again when you're back online.");
          try {
            await remove(x.dataset.gone);
            toast(early ? "Removed" : "Taken down");
          } catch (e) {
            console.warn("shapes", e);
            toast(isDenied(e) ? "Its night has already come." : "That didn't work. Try again.");
          }
          again();
        }),
    );
  }
  el.innerHTML = `<p class="muted small">…</p>`;
  load();
  return load;
}

export const shapesSheet = (changed) => {
  const s = openSheet(`<h3 class="sheet-title">Something in the sky for ${S.p.otherHtml}</h3><div id="sh-box"></div>`, { label: `Something in the sky for ${S.p.other}` });
  mountShapes($("#sh-box", s.el), { changed });
};

/** From Home and Our sky: the board, or today's own when it's already up. Before it opens (only he is
    there then), the list with its nights. */
export const drawToday = (sent) => (skyTime() || mineToday() ? shapesSheet(sent) : drawOne({ sent }));
export const drawWords = () => (!skyTime() && mineToday() ? "your drawing is up there today" : draft().lines.length ? `go on with your drawing for ${S.p.otherHtml}` : `draw something for ${S.p.otherHtml}`);

/* ---------------- the way to the other's ---------------- */

let repaint = null; // the way back that's on the screen now: midnight may have drawn it again
/** `link`: an element for the quiet way there. `changed(drawing or null)`: tonight's, once it's watched (or
    undefined while one waits). Before it opens, a new one shows by itself once, never in the last hour.
    After, it's only said. Returns a function that repaints. */
export function mountSky(link, { auto = () => true, changed = () => {}, card = false } = {}) {
  let list = [];
  const user = S.user;
  const before = skyTime();
  const here = () => link.isConnected && S.user === user && skyTime() === before;
  const open = (s) =>
    !(before && launchAt() - serverNow() <= LAST) &&
    openNight(s, {
      others: (now) => {
        const rest = list.filter((x) => x.id !== now.id);
        const waiting = rest.filter((x) => !isJoined(x));
        // The ones that wait first, then back through the older ones.
        return waiting.length || !before ? waiting : [...rest.filter((x) => x.id < now.id).reverse(), ...rest.filter((x) => x.id > now.id).reverse()];
      },
      onClose: () => repaint && repaint(),
    });
  const paint = () => {
    if (!before) list = recentTheirs();
    const waiting = list.filter((s) => !isJoined(s));
    link.hidden = before ? !list.length : !waiting.length;
    if (!link.hidden) {
      link.innerHTML = before && !(card && waiting.length)
        ? `<button class="link night-link"><span aria-hidden="true">✧</span> ${waiting.length ? "there's something up in the sky" : "look up again"}</button>`
        : `<button class="card sky-card"><span class="sky-card-mark" aria-hidden="true">✧</span><span><b>${S.p.otherHtml} drew you something</b><small>touch the sky to watch it</small></span></button>`;
      $("button", link).onclick = () => open(waiting[0] || list.at(-1));
    }
    const tonight = list.find((s) => s.day === dayKey());
    changed(!tonight ? null : isJoined(tonight) ? tonight : undefined);
  };
  const load = async () => {
    const [found] = await Promise.all([theirs(), loadJoined()]);
    if (!here()) return;
    list = found;
    paint();
    if (early.on) setTimeout(() => here() && load().catch(() => {}), 30000);
    const fresh = list.find((s) => !isJoined(s) && !wasShown(s));
    const free = !night && !$(".sheet-wrap") && document.visibilityState === "visible" && launchAt() - serverNow() > 36e5;
    if (fresh && free && auto()) open(list.find((s) => !isJoined(s)));
  };
  link.hidden = true;
  repaint = () => here() && paint();
  if (before) load().catch((e) => (console.warn("sky", e), changed(null)));
  else {
    changed(null);
    loadJoined().then(() => {
      if (!here()) return;
      followRecent();
      paint();
    });
  }
  return repaint;
}

/* ---------------- in Our sky ---------------- */

/** Softly, behind the stars: the newest ones. */
export const hungHtml = (all) =>
  upNow(all)
    .map(({ s, n }) => {
      const { k, dx, dy, box } = hangAt(s, n);
      return `<g class="hung" data-shape="${esc(s.id)}" transform="translate(${dx.toFixed(2)} ${dy.toFixed(2)}) scale(${k.toFixed(3)})"><rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}" fill="transparent"/>${linesHtml(s.lines, { glow: false })}</g>`;
    })
    .join("");
/** All of them, as pictures. Drawn only when they're asked for. */
export function mountHungList(el, all) {
  el.innerHTML = all.length ? `<details class="fold"><summary>all the drawings (${all.length})</summary><div class="shape-grid"></div></details>` : "";
  const d = $("details", el);
  if (d)
    d.ontoggle = () => {
      const g = $(".shape-grid", d);
      if (d.open && !g.firstChild) g.innerHTML = [...all].reverse().map((s) => `<button data-shape="${esc(s.id)}">${picture(s.lines)}<small>${esc(fmtKey(s.day))}<br>by ${S.p.htmlOf(s.by)}</small></button>`).join("");
    };
}
/** One of them again. */
export const watchAgain = (s) => openNight(s, { now: true });

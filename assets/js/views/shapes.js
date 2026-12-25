/* Star shapes on the screen: joining one (a night sky over everything), drawing one, and the way to
   them from the countdown, from Home and from Our sky. What they are is in ../shapes.js. */
import { S, launchAt, serverNow } from "../state.js";
import { $, $$, esc, ask, toast, buzz, openSheet, reduceMotion, isDenied, rng } from "../ui.js";
import { dayKey, fmtKey, addDays } from "../time.js";
import { cleanNote } from "./doornote.js";
import {
  early, MAX_TEXT, MIN, MAX, STARTS, at, place, roomFor, far, pathOf, hangAt, skyTime, nights, theirs, isJoined, wasShown, markShown, markJoined, loadJoined, progress, keepProgress, mine, save, remove,
} from "../shapes.js";

const signed = (s, cls = "") =>
  `${s.text
    .split("\n")
    .filter(Boolean)
    .map((r) => `<p>${esc(r)}</p>`)
    .join("")}<p class="${cls || "door-from"}">— ${S.p.htmlOf(s.by)}</p>`;
/** The note of a joined one, for the countdown. */
export const shapeNote = (s) => (s && s.text ? signed(s) : "");

/* ---------------- joining one ---------------- */

const REACH = 9; // how near the finger has to come, in hundredths of the sky's width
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

/** Puts the sky over everything. `trying`: his own, to see what it's like; nothing is remembered. */
export function openNight(shape, { trying = false, others = () => [], onClose } = {}) {
  closeNight();
  const last = document.activeElement;
  const el = document.createElement("div");
  el.className = "night";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", "The night sky");
  document.body.append(el);
  document.body.classList.add("has-night");
  let stopShape = () => {};
  let timer;
  const entry = {
    close() {
      if (night !== entry) return;
      night = null;
      clearInterval(timer);
      stopShape();
      removeEventListener("keydown", keys, true);
      el.remove();
      document.body.classList.remove("has-night");
      if (last && last.isConnected && last.focus) last.focus({ preventScroll: true });
      if (onClose) onClose();
    },
  };
  night = entry;
  const keys = (e) => {
    if (e.key === "Escape") {
      e.stopImmediatePropagation();
      return entry.close();
    }
    if (e.key !== "Tab") return;
    // Tab stays in the sky.
    e.stopImmediatePropagation();
    e.preventDefault();
    const all = $$("button", el).filter((b) => !b.hidden);
    const i = all.indexOf(document.activeElement);
    (all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length] || all[0]).focus();
  };
  addEventListener("keydown", keys, true);
  if (!trying) timer = setInterval(() => launchAt() - serverNow() < LAST && entry.close(), 1000);
  const show = (s) => {
    stopShape();
    stopShape = mountJoin(el, s, { trying, others, close: entry.close, next: show });
  };
  show(shape);
  return entry;
}

function mountJoin(el, shape, { trying, others, close, next }) {
  const pts = shape.points.map(at);
  const total = pts.length + (shape.closed ? 1 : 0); // touches it takes
  const target = (n) => pts[n % pts.length];
  let done = trying ? 0 : isJoined(shape) ? total : Math.min(progress(shape), total - 1);
  el.innerHTML = `
    ${backdrop()}
    <p class="night-title hand" id="nt-title">someone left you something up here</p>
    <svg class="night-sky" id="nt-sky" viewBox="0 0 100 140" aria-hidden="true">
      <path class="night-line" id="nt-line" />
      <line class="night-lead" id="nt-lead" hidden />
      ${pts.map((p) => `<circle class="night-star" cx="${p.x}" cy="${p.y}" r="1.5"/>`).join("")}
      <circle class="night-ring" id="nt-ring" r="4.4" />
    </svg>
    <div class="night-note hand" id="nt-note" tabindex="-1" hidden></div>
    <p class="sr-only" id="nt-say" role="status"></p>
    <div class="night-foot">
      <button class="night-btn night-step" id="nt-next">join the next star</button>
      <button class="night-btn" id="nt-more" hidden>another one</button>
      <button class="night-btn" id="nt-close">${trying ? "back" : "not now"}</button>
    </div>`;
  const sky = $("#nt-sky", el);
  const line = $("#nt-line", el);
  const lead = $("#nt-lead", el);
  const ring = $("#nt-ring", el);
  const stars = $$(".night-star", sky);
  const say = (t) => ($("#nt-say", el).textContent = t);

  const paint = () => {
    const whole = done >= total;
    line.setAttribute("d", done > 1 ? pathOf(pts.slice(0, Math.min(done, pts.length)), whole && shape.closed) : "");
    stars.forEach((c, i) => c.classList.toggle("on", i < done));
    ring.toggleAttribute("hidden", whole);
    if (!whole) {
      ring.setAttribute("cx", target(done).x);
      ring.setAttribute("cy", target(done).y);
    }
  };
  const finish = (fresh) => {
    lead.setAttribute("hidden", "");
    el.classList.add("whole");
    $("#nt-title", el).textContent = "";
    $("#nt-next", el).hidden = true;
    $("#nt-close", el).textContent = trying ? "back" : "go on";
    const more = trying ? [] : others(shape);
    const b = $("#nt-more", el);
    b.hidden = !more.length;
    b.onclick = () => next(more[0]);
    const note = $("#nt-note", el);
    note.innerHTML = signed(shape, "night-from");
    note.hidden = false;
    if (!fresh) return;
    if (!trying) markJoined(shape);
    buzz(25);
    note.focus({ preventScroll: true });
  };
  const step = () => {
    done++;
    if (!trying && done < total) keepProgress(shape, done);
    paint();
    if (done >= total) return finish(true);
    buzz(8);
    say(done === pts.length ? "one line left" : `${done} of ${pts.length} joined`);
  };

  /* A finger or a mouse. Lifting it keeps what's joined; it goes on from any place. */
  let finger = null; // where it was, while it's down
  // The 100 by 140 sits in the middle of whatever room there is.
  const size = () => {
    const r = sky.getBoundingClientRect();
    const k = Math.min(r.width / 100, r.height / 140) || 1;
    return { k, x: r.left + (r.width - 100 * k) / 2, y: r.top + (r.height - 140 * k) / 2 };
  };
  const where = (e) => {
    const s = size();
    return { x: (e.clientX - s.x) / s.k, y: (e.clientY - s.y) / s.k };
  };
  /** How close the way from a to b comes to p: a quick finger skips places. */
  const near = (p, a, b) => {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = dx || dy ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
    return far(p, { x: a.x + dx * t, y: a.y + dy * t });
  };
  const follow = (to) => {
    const reach = Math.max(REACH, 26 / size().k); // never less than 26 px
    let a = finger;
    while (done < total && near(target(done), a, to) <= reach) {
      a = target(done);
      step();
    }
    finger = to;
    if (done && done < total) {
      const p = pts[(done - 1) % pts.length];
      for (const [k, v] of [["x1", p.x], ["y1", p.y], ["x2", to.x], ["y2", to.y]]) lead.setAttribute(k, v.toFixed(2));
      lead.removeAttribute("hidden");
    }
  };
  const down = (e) => {
    finger = where(e);
    if (done < total) follow(finger);
  };
  const move = (e) => finger && done < total && follow(where(e));
  const up = () => {
    finger = null;
    lead.setAttribute("hidden", "");
  };
  /* A finger is followed by its touches: a browser takes the pointer away when it thinks of scrolling.
     Holding them back also stops the page from moving, and Safari from going back, under it. */
  let one = null; // the first finger; others are ignored
  const button = (e) => e.target.closest && e.target.closest("button");
  const mine = (e) => [...e.changedTouches].find((t) => t.identifier === one);
  const touchStart = (e) => {
    if (button(e)) return;
    if (e.cancelable) e.preventDefault();
    if (one !== null && [...e.touches].some((t) => t.identifier === one)) return;
    one = e.changedTouches[0].identifier;
    down(e.changedTouches[0]);
  };
  const touchMove = (e) => {
    if (one === null) return;
    if (e.cancelable) e.preventDefault();
    if (mine(e)) move(mine(e));
  };
  const touchEnd = (e) => {
    if (!mine(e)) return;
    one = null;
    up();
  };
  const mouse = (f) => (e) => e.pointerType !== "touch" && one === null && e.isPrimary && f(e);
  const on = [
    ["touchstart", touchStart],
    ["touchmove", touchMove],
    ["touchend", touchEnd],
    ["touchcancel", touchEnd],
    ["pointerdown", mouse((e) => !button(e) && down(e))],
    ["pointermove", mouse(move)],
    ["pointerup", mouse(up)],
    ["pointercancel", mouse(up)],
  ];
  for (const [k, f] of on) el.addEventListener(k, f, { passive: false });

  $("#nt-next", el).onclick = step;
  $("#nt-close", el).onclick = close;
  el.classList.remove("whole");
  paint();
  if (done >= total) finish(false);
  if (!trying) markShown(shape);
  setTimeout(() => ($("#nt-next", el).hidden ? $("#nt-close", el) : $("#nt-next", el))?.focus({ preventScroll: true }), 40);
  return () => on.forEach(([k, f]) => el.removeEventListener(k, f));
}

/* ---------------- the way to them ---------------- */

let repaint = null; // the way back that's on the screen now: midnight may have drawn it again
/** `link`: an element for the quiet way back. `changed(shape or null)`: tonight's, once it's joined (or
    undefined while one waits). Opens by itself once, never in the last hour. Returns a function that repaints. */
export function mountSky(link, { auto = () => true, changed = () => {} } = {}) {
  let list = [];
  const user = S.user;
  const here = () => link.isConnected && S.user === user && skyTime();
  const open = (s) =>
    launchAt() - serverNow() > LAST &&
    openNight(s, {
      others: (now) => {
        const rest = list.filter((x) => x.id !== now.id);
        const waiting = rest.filter((x) => !isJoined(x));
        // The ones that wait first, then back through the older ones.
        return waiting.length ? waiting : [...rest.filter((x) => x.id < now.id).reverse(), ...rest.filter((x) => x.id > now.id).reverse()];
      },
      onClose: () => repaint && repaint(),
    });
  const paint = () => {
    if (!list.length) return changed(null);
    const waiting = list.filter((s) => !isJoined(s));
    link.innerHTML = `<button class="link night-link"><span aria-hidden="true">✧</span> ${waiting.length ? "there's something up in the sky" : "look up again"}</button>`;
    link.hidden = false;
    $("button", link).onclick = () => open(waiting[0] || list.at(-1));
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
  if (skyTime()) load().catch((e) => (console.warn("sky", e), changed(null)));
  else changed(null);
  return repaint;
}

/* ---------------- drawing one ---------------- */

const picture = (points, closed, cls = "") => {
  const p = points.map(at);
  return `<svg class="shape-pic ${cls}" viewBox="0 0 100 140" aria-hidden="true"><path d="${pathOf(p, closed && p.length > 2)}"/>${p.map((a) => `<circle cx="${a.x}" cy="${a.y}" r="2.4"/>`).join("")}</svg>`;
};
const nightName = (day) => (day === addDays(dayKey(), 1) ? `tonight at midnight (${fmtKey(day)})` : `at midnight on ${fmtKey(day)}`);

/** His in the admin sheet, hers in a sheet of its own: the ones that wait, and a way to draw. */
export function mountShapes(el, { changed = () => {} } = {}) {
  let list = null;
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
  const free = () => nights().filter((d) => !list.some((s) => s.day === d));
  function paint() {
    if (!list) {
      el.innerHTML = `<p class="muted small">These couldn't load just now. <button class="link">Try again</button></p>`;
      $("button", el).onclick = load;
      return;
    }
    const today = dayKey();
    const open = skyTime();
    el.innerHTML = `
      <p class="muted small">${open ? `${S.p.isMaz ? `Draw a few stars and write a line. ${S.p.otherHtml} joins them on that night, and then your line shows.` : `Draw a few stars, and ${S.p.otherHtml} joins them on that night.`} One for each night, until it opens. After that they all hang in Our sky.${nights().length ? "" : " The last night has begun, so no new ones."}` : `It's open now, so no new ones. They all hang in <a class="link" href="#/sky">Our sky</a>.`}</p>
      ${open && free().length ? `<button class="btn btn-quiet" data-new>Draw one</button>` : ""}
      ${list
        .map(
          (s) => `<div class="shape-row">${picture(s.points, s.closed)}<div><b>${esc(fmtKey(s.day))}</b>${s.text ? `<small class="muted"><bdi>${esc(s.text)}</bdi></small>` : S.p.isMaz ? `<small class="muted">without words</small>` : ""}
            ${open && s.day > today ? `<span class="line-actions"><button class="link small" data-edit="${s.day}">change</button><button class="link small" data-try="${s.day}">try it</button><button class="link small" data-gone="${s.day}">remove</button></span>` : ""}</div></div>`,
        )
        .join("")}`;
    const get = (d) => list.find((s) => s.day === d);
    const b = $("[data-new]", el);
    if (b) b.onclick = () => drawSheet({ free, load, changed });
    $$("[data-edit]", el).forEach((x) => (x.onclick = () => drawSheet({ free, load, changed, was: get(x.dataset.edit) })));
    $$("[data-try]", el).forEach((x) => (x.onclick = () => openNight(get(x.dataset.try), { trying: true })));
    $$("[data-gone]", el).forEach(
      (x) =>
        (x.onclick = async () => {
          if (!(await ask("Remove this one?", { yes: "Remove" }))) return;
          if (!navigator.onLine) return toast("No connection right now. Try again when you're back online.");
          try {
            await remove(x.dataset.gone);
            toast("Removed");
          } catch (e) {
            console.warn("shapes", e);
            toast(isDenied(e) ? "Its night has already come." : "That didn't work. Try again.");
          }
          await load();
          changed(list);
        }),
    );
  }
  el.innerHTML = `<p class="muted small">…</p>`;
  load();
  return load;
}

/** Hers, from the countdown. */
export const shapesSheet = (changed) => {
  const s = openSheet(`<h3 class="sheet-title">Something in the sky for ${S.p.otherHtml}</h3><div id="sh-box"></div>`, { label: `Something in the sky for ${S.p.other}` });
  mountShapes($("#sh-box", s.el), { changed });
};

function drawSheet({ free, load, changed, was = null }) {
  let points = was ? [...was.points] : [];
  let closed = was ? was.closed : true;
  let busy = false;
  let cursor = null; // for the arrow keys
  const s = openSheet(
    `<h3 class="sheet-title">${was ? "Change this one" : "Draw one"}</h3>
     <label class="field"><span>It opens</span><select id="dr-day"></select></label>
     <p class="muted small" id="dr-hint" role="status"></p>
     <div class="draw-box"><svg id="dr-sky" viewBox="0 0 100 140" tabindex="0" role="application" aria-label="The sky. Tap to put a star, or move with the arrow keys and press Enter."></svg></div>
     <div class="chips chips-small">
       <button class="chip" id="dr-undo">undo</button>
       <button class="chip" id="dr-closed" aria-pressed="true">closed shape</button>
       ${Object.keys(STARTS).map((k) => `<button class="chip" data-start="${k}">${k}</button>`).join("")}
     </div>
     <label class="field"${S.p.isMaz ? "" : " hidden"}><span>Your line (you can leave it empty)</span><textarea id="dr-text" class="letter-input" rows="2" maxlength="${MAX_TEXT}">${esc(was ? was.text : "")}</textarea></label>
     <p class="form-msg" id="dr-msg" role="alert"></p>
     <div class="row-actions"><button class="btn btn-quiet" id="dr-try">Try it</button><button class="btn btn-primary" id="dr-save">${was ? "Save the change" : "Leave it"}</button></div>`,
    { label: "Draw a star shape" },
  );
  const pick = $("#dr-day", s.el);
  // A night that has come is no longer one to choose.
  const paintDays = (want) => {
    const days = [...(was ? [was.day] : []), ...free()].filter((d) => d > dayKey()).sort();
    pick.innerHTML = days.map((d) => `<option value="${d}">${esc(nightName(d))}</option>`).join("");
    if (days.includes(want)) pick.value = want;
    return days.length;
  };
  paintDays(was && was.day);
  const come = () => (msg.textContent = paintDays() ? "That night has come. Pick another one." : "It opens too soon for a new one.");
  const sky = $("#dr-sky", s.el);
  const hint = $("#dr-hint", s.el);
  const msg = $("#dr-msg", s.el);
  const now = () => ({ id: "", day: pick.value, by: S.user.uid, points, closed: closed && points.length > 2, text: S.p.isMaz ? cleanNote($("#dr-text", s.el).value) : "" });
  const bg = rng("draw");
  const faint = Array.from({ length: 50 }, () => `<circle class="bg" cx="${(bg() * 100).toFixed(1)}" cy="${(bg() * 140).toFixed(1)}" r="${(0.2 + bg() * 0.3).toFixed(2)}"/>`).join("");

  const paint = (words) => {
    const p = points.map(at);
    sky.innerHTML = `${faint}<path d="${pathOf(p, closed && p.length > 2)}"/>${p.map((a, i) => `<circle class="star${i ? "" : " first"}" cx="${a.x}" cy="${a.y}" r="2"/>`).join("")}${cursor ? `<circle class="cursor" cx="${cursor.x}" cy="${cursor.y}" r="4"/>` : ""}`;
    hint.textContent = words || (!points.length ? "Tap where the first star goes." : points.length < MIN ? "Tap the next one." : points.length >= MAX ? "That's all the stars it can hold." : "Another one, or leave it like this.");
    $("#dr-undo", s.el).disabled = !points.length;
    $("#dr-closed", s.el).setAttribute("aria-pressed", closed);
    $("#dr-closed", s.el).classList.toggle("on", closed);
    $("#dr-try", s.el).disabled = $("#dr-save", s.el).disabled = busy || points.length < MIN;
  };
  const put = (x, y) => {
    msg.textContent = "";
    if (points.length >= MAX) return paint();
    const p = place(x, y);
    if (!roomFor(points, p)) return paint("A little further from the others, so a finger can find it.");
    points = [...points, p];
    buzz(8);
    paint();
  };
  sky.onclick = (e) => {
    const r = sky.getBoundingClientRect();
    cursor = null;
    put(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 140);
  };
  sky.onkeydown = (e) => {
    const move = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key];
    if (move) {
      e.preventDefault();
      cursor = cursor ? { x: Math.max(10, Math.min(90, cursor.x + move[0])), y: Math.max(10, Math.min(130, cursor.y + move[1])) } : { x: 50, y: 70 };
      return paint(`${cursor.x} across, ${cursor.y} down`);
    }
    if ((e.key === "Enter" || e.key === " ") && cursor) {
      e.preventDefault();
      put(cursor.x, cursor.y);
    }
  };
  $("#dr-undo", s.el).onclick = () => {
    points = points.slice(0, -1);
    paint();
  };
  $("#dr-closed", s.el).onclick = () => {
    closed = !closed;
    paint();
  };
  $$("[data-start]", s.el).forEach(
    (b) =>
      (b.onclick = async () => {
        const same = Object.values(STARTS).some((v) => String(v) === String(points));
        if (points.length && !same && !(await ask("Start over with this shape?", { yes: "Start over" }))) return;
        points = [...STARTS[b.dataset.start]];
        closed = true;
        paint();
      }),
  );
  $("#dr-try", s.el).onclick = () => openNight(now(), { trying: true });
  $("#dr-save", s.el).onclick = async () => {
    msg.textContent = "";
    if (busy) return;
    if (!navigator.onLine) return void (msg.textContent = "No connection right now. Try again when you're back online.");
    busy = true;
    paint();
    try {
      const it = now();
      if (it.day <= dayKey()) return void come();
      const how = await Promise.race([save(it, was && was.day), new Promise((_, no) => setTimeout(() => no(new Error("no answer")), 20000))]);
      if (how === "taken") return void (msg.textContent = "There's already one for that night. Pick another one.");
      toast(`It's up there for ${fmtKey(it.day)}`);
      s.close();
      changed(await load());
    } catch (e) {
      console.warn("shapes", e);
      if (isDenied(e)) come();
      else msg.textContent = "That didn't save. Try again.";
    } finally {
      busy = false;
      if (s.el.isConnected) paint();
    }
  };
  paint();
}

/* ---------------- in Our sky ---------------- */

/** Softly, behind the stars. */
export const hungHtml = (all) =>
  all
    .map((s, n) => {
      const p = hangAt(s, n);
      const d = pathOf(p, s.closed);
      return `<g class="hung" data-shape="${esc(s.id)}"><path class="hung-touch" d="${d}"/><path class="hung-line" d="${d}"/>${p.map((a) => `<circle cx="${a.x.toFixed(2)}" cy="${a.y.toFixed(2)}" r=".42"/>`).join("")}</g>`;
    })
    .join("");
/** The same ones as a list, for who can't tap a line. */
export const hungList = (all) =>
  all.length
    ? `<details class="fold"><summary>the shapes up here</summary>${all.map((s) => `<button class="link" data-shape="${esc(s.id)}">${esc(fmtKey(s.day))}, by ${S.p.htmlOf(s.by)}</button>`).join("")}</details>`
    : "";
export function shapeSheet(s) {
  openSheet(`${picture(s.points, s.closed, "shape-big")}<p class="meta shape-when">${esc(fmtKey(s.day))} · drawn by ${S.p.htmlOf(s.by)}</p>${s.text ? `<div class="door-note hand">${signed(s)}</div>` : ""}`, {
    className: "sheet-small",
    label: "A shape in our sky",
  });
}

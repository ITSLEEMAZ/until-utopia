/* The admin sheet as short sections that open and close, a bar that goes to any of them, and a mark
   where something isn't saved yet. Which ones are open is remembered on this device. */
import { S } from "../state.js";
import { $, $$, esc, ask, store } from "../ui.js";

const OPEN = "admin-open";
let root = null;
let parts = []; // { id, name, unsaved }
let timer;

const card = (id) => $("#" + id, root);
const isShut = (id) => $(".ad-body", card(id)).hidden;
const opened = () => store.get(OPEN, ["ad-ready", "ad-ahead"]);
const EVENTS = ["input", "click", "change"];

/** `unsaved`: { id: () => is something typed there that isn't saved? } */
export function mountSections(el, unsaved) {
  root = el;
  parts = $$(".admin-card", el).map((c) => {
    const h = $(".section-title", c);
    const name = h.textContent;
    const body = document.createElement("div");
    body.className = "ad-body";
    body.id = c.id + "-in";
    while (h.nextSibling) body.append(h.nextSibling);
    h.innerHTML = `<button class="ad-head" aria-expanded="false" aria-controls="${body.id}"><span>${esc(name)}</span><small class="ad-mark" hidden>not saved yet</small><i aria-hidden="true"></i></button>`;
    c.append(body);
    $("button", h).onclick = () => show(c.id, body.hidden);
    return { id: c.id, name, unsaved: unsaved[c.id] || (() => false) };
  });
  const on = opened();
  for (const p of parts) show(p.id, on.includes(p.id), false);

  const bar = $("#ad-bar", el);
  bar.innerHTML = `<label class="field"><span class="sr-only">Go to a part of the admin sheet</span><select id="ad-go"></select></label><button class="btn btn-quiet" id="ad-all"></button>`;
  $("#ad-go", bar).onchange = (e) => {
    const id = e.target.value;
    e.target.value = "";
    if (id) goTo(id);
  };
  $("#ad-all", bar).onclick = () => {
    const open = parts.some((p) => !card(p.id).hidden && !isShut(p.id));
    for (const p of parts) show(p.id, !open, false);
    keep();
    paintSections();
  };
  // Typing, or a switch, anywhere here.
  for (const k of EVENTS) el.addEventListener(k, soon);
  addEventListener("beforeunload", hold);
  paintSections();
}
export function unmountSections() {
  removeEventListener("beforeunload", hold);
  if (root) for (const k of EVENTS) root.removeEventListener(k, soon);
  clearTimeout(timer);
}

function soon() {
  clearTimeout(timer);
  timer = setTimeout(paintSections, 60);
}

const keep = () => store.set(OPEN, parts.filter((p) => !isShut(p.id)).map((p) => p.id));
function show(id, on, remember = true) {
  const c = card(id);
  $(".ad-body", c).hidden = !on;
  $(".ad-head", c).setAttribute("aria-expanded", on);
  if (!remember) return;
  keep();
  paintSections();
}
/** Something inside is about to be shown or used: its section has to be open. */
export const openSection = (id) => show(id, true);

export function goTo(id) {
  show(id, true);
  const c = card(id);
  c.scrollIntoView({ block: "start" });
  // What's still loading above it pushes it away: back to it, unless he has moved on himself.
  let moved = false;
  const stop = () => (moved = true);
  for (const k of ["touchstart", "wheel", "keydown", "pointerdown"]) addEventListener(k, stop, { once: true, passive: true });
  for (const ms of [250, 700, 1500]) setTimeout(() => !moved && c.isConnected && c.scrollIntoView({ block: "start" }), ms);
  $(".ad-head", c).focus({ preventScroll: true });
}

/** The marks, and the names in the bar. */
export function paintSections() {
  const go = root && $("#ad-go", root);
  if (!go) return;
  const shown = parts.filter((p) => !card(p.id).hidden);
  let html = `<option value="">Go to…</option>`;
  for (const p of shown) {
    const not = p.unsaved();
    $(".ad-mark", card(p.id)).hidden = !not;
    html += `<option value="${p.id}">${esc(p.name)}${not ? " · not saved yet" : ""}</option>`;
  }
  if (go.dataset.html !== html) go.innerHTML = go.dataset.html = html;
  $("#ad-all", root).textContent = shown.some((p) => !isShut(p.id)) ? "Close all" : "Open all";
}

/* ---------------- leaving ---------------- */

const waiting = () => (root && $("#ad-go", root) ? parts.filter((p) => p.unsaved()).map((p) => p.name) : []);
/** Closing the page or going to another one: the browser asks in its own words (iPhones often don't). */
function hold(e) {
  if (!S.user || !waiting().length) return; // signing out never waits
  e.preventDefault();
  e.returnValue = "";
}
/** Asked before another screen takes the place of this one. */
export async function mayLeaveAdmin() {
  const names = waiting();
  if (!names.length) return true;
  return ask("Leave without saving?", { yes: "Leave", no: "Stay here", detail: [`Not saved yet: ${names.join(", ")}.`, "Leaving lets go of what you typed there."] });
}

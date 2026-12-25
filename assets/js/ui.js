/* Small UI helpers shared by every screen. */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Plain text → paragraphs, escaped. */
export const paras = (text) =>
  String(text || "")
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");

export const buzz = (ms = 10) => {
  if (!navigator.vibrate || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return;
  try {
    navigator.vibrate(ms);
  } catch {}
};

export const store = {
  get(k, fallback) {
    try {
      const v = localStorage.getItem("b2b:" + k);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem("b2b:" + k, JSON.stringify(v));
    } catch {}
  },
};

/* A star, a stamp, "we did it": without a connection they're kept on the phone and go by themselves
   later, and the database only answers then. So nobody waits for that answer.
   True once it's saved, false when it's on its way; throws when it was refused. */
export const LATER = "Saved. It goes when you're back online.";
export function sent(going) {
  going.catch(() => {});
  if (!navigator.onLine) return Promise.resolve(false);
  return Promise.race([going.then(() => true), new Promise((ok) => setTimeout(() => ok(false), 4000))]);
}

/* What stays on this phone after signing out: how it looks, what was put away, and what the bell
   needs. No words of theirs, except what isn't sent yet: that goes only when `whose` says so. */
const STAYS = /^b2b:(theme$|text$|opened-c$|how-seen$|install-hidden$|bell-|push-|seen:|suggestions-|rec-unfinished$|wipe$)/;
const WORDS = /^b2b:(unsent|words):/;
export function forgetPrivate(whose = "") {
  try {
    const all = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const k of all) {
      const theirs = WORDS.test(k) && k.split(":")[2] !== whose;
      if ((k.startsWith("b2b:") && !STAYS.test(k) && !theirs) || (k.startsWith("b2b-sideb:") && k !== "b2b-sideb:seen")) localStorage.removeItem(k);
    }
  } catch {}
}

let toastTimer;
export function toast(msg) {
  const t = $("#toast");
  t.textContent = "";
  t.textContent = msg; // again, so the same words are read out twice too
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), Math.max(2600, 1200 + msg.length * 60)); // time to read a longer one
}

/* ---------- where the focus was ---------- */
/* What to look for when the page has been drawn again and the button itself is gone. */
function wayTo(el) {
  if (!el || el === document.body || !el.matches) return "";
  if (el.id) return "#" + CSS.escape(el.id);
  const a = [...el.attributes].find((x) => /^data-|^href$/.test(x.name) && x.value);
  return a ? `${el.localName}[${a.name}="${CSS.escape(a.value)}"]` : "";
}
/** Draw `root` again without losing the button someone was on. */
export function keepFocus(root, draw) {
  const was = root && root.contains(document.activeElement) ? document.activeElement : null;
  const way = wayTo(was);
  draw();
  if (!was || was.isConnected || !way) return;
  const now = root.querySelector(way);
  if (now) now.focus({ preventScroll: true });
}

/* ---------- bottom sheets (centered dialog on wide screens) ---------- */
const stack = [];
let named = 0;
/* Only the top one can be reached, also with VoiceOver. (The player stays: it's in front.) */
const quiet = () => {
  for (const el of [$(".col"), $("#tabs")]) if (el) el.inert = stack.length > 0;
  stack.forEach((s, i) => (s.el.inert = i < stack.length - 1));
};

export function openSheet(html, { onClose, className = "", label = "" } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `
    <div class="sheet ${className}" role="dialog" aria-modal="true" ${label ? `aria-label="${esc(label)}"` : ""}>
      <button class="sheet-close" data-close aria-label="Close">×</button>
      <div class="sheet-body">${html}</div>
    </div>`;
  const last = document.activeElement;
  const way = wayTo(last);
  if (!label && $(".sheet-title", wrap)) {
    $(".sheet-title", wrap).id = "sheet-title-" + ++named;
    $(".sheet", wrap).setAttribute("aria-labelledby", "sheet-title-" + named);
  }
  document.body.appendChild(wrap);
  document.body.classList.add("has-sheet");
  requestAnimationFrame(() => wrap.classList.add("in"));
  const entry = {
    el: wrap,
    body: $(".sheet-body", wrap),
    close() {
      const i = stack.indexOf(entry);
      if (i < 0) return;
      stack.splice(i, 1);
      wrap.classList.remove("in");
      setTimeout(() => wrap.remove(), reduceMotion() ? 0 : 220);
      if (!stack.length) document.body.classList.remove("has-sheet");
      quiet();
      // Back to where it was opened from, or to the page when that's gone.
      const back = last && last !== document.body && last.isConnected ? last : (way && document.querySelector(way)) || $("#screen");
      if (back) back.focus({ preventScroll: true });
      onClose && onClose();
    },
  };
  wrap.addEventListener("click", (e) => {
    if (e.target === wrap || e.target.closest("[data-close]")) entry.close();
  });
  stack.push(entry);
  quiet();
  setTimeout(() => $(".sheet-close", wrap).focus({ preventScroll: true }), 30);
  return entry;
}

/* An iPhone's keyboard covers the page without telling it. While it's up, a sheet keeps to what can
   still be seen, so its end can be reached and what was tapped stays in sight. */
const seen = window.visualViewport;
let tapped = null; // where in the sheet the finger was, before the keyboard came
function makeRoom() {
  const html = document.documentElement;
  const box = document.activeElement;
  const up = !!box && box.matches("input, textarea, select") && seen.scale < 1.05 && html.clientHeight - seen.height > 120;
  const was = html.classList.contains("keyboard");
  html.classList.toggle("keyboard", up);
  if (!up) return;
  html.style.setProperty("--seen-top", seen.offsetTop + "px");
  html.style.setProperty("--seen-height", seen.height + "px");
  const sheet = !was && box.closest(".sheet");
  if (!sheet) return;
  if (tapped && tapped.box === box) {
    if (tapped.y > sheet.clientHeight - 50) sheet.scrollTop += tapped.y - sheet.clientHeight * 0.5;
  } else {
    const under = box.getBoundingClientRect().bottom - sheet.getBoundingClientRect().bottom + 16;
    if (under > 0 && box.localName !== "textarea") sheet.scrollTop += under;
  }
}
if (seen) {
  seen.addEventListener("resize", makeRoom);
  seen.addEventListener("scroll", () => document.documentElement.classList.contains("keyboard") && makeRoom());
  addEventListener("focusout", () => setTimeout(makeRoom, 100));
  addEventListener("pointerdown", (e) => {
    const sheet = e.target.closest && e.target.closest(".sheet");
    tapped = sheet && { box: e.target, y: e.clientY - sheet.getBoundingClientRect().top };
  });
}

export const closeAllSheets = () => [...stack].reverse().forEach((s) => s.close());

addEventListener("keydown", (e) => {
  if (!stack.length) return;
  const top = stack[stack.length - 1];
  if (e.key === "Escape") return top.close();
  if (e.key !== "Tab") return;
  // Tab goes round inside the sheet, and into the player when it's open.
  const inside = [top.el, $("#player")].flatMap((box) =>
    box ? [...box.querySelectorAll("a[href], button, input, textarea, select, summary, iframe, [tabindex]")] : [],
  ).filter((x) => x.tabIndex >= 0 && !x.disabled && x.checkVisibility?.() !== false && x.getClientRects().length);
  if (!inside.length) return;
  const at = inside.indexOf(document.activeElement);
  const next = at < 0 ? top.el.querySelector("[data-close]") : inside.at((at + (e.shiftKey ? -1 : 1)) % inside.length);
  // Next to each other in the sheet: the browser does it better (dates have parts).
  const step = inside.indexOf(next) - at;
  if (at >= 0 && step === (e.shiftKey ? -1 : 1) && top.el.contains(next) === top.el.contains(inside[at])) return;
  e.preventDefault();
  next.focus();
});

/* One of several: the arrows go from one to the next, as in any such list. */
addEventListener("keydown", (e) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  const group = step && e.target.closest && e.target.closest("[role=radiogroup]");
  if (!group || !e.target.matches("[role=radio]")) return;
  const all = $$("[role=radio]", group).filter((x) => !x.disabled && x.getClientRects().length);
  const next = all.at((all.indexOf(e.target) + step) % all.length);
  e.preventDefault();
  next.focus();
  next.click();
});

/** A calm yes/no question in a small sheet. Resolves true/false. */
export function ask(question, { yes = "Yes", no = "Not now", detail = "" } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const s = openSheet(
      `<h3 class="sheet-title">${esc(question)}</h3>
       ${[detail].flat().filter(Boolean).map((d) => `<p class="muted">${esc(d)}</p>`).join("")}
       <div class="row-actions">
         <button class="btn btn-quiet" data-no>${esc(no)}</button>
         <button class="btn btn-primary" data-yes>${esc(yes)}</button>
       </div>`,
      { className: "sheet-small", onClose: () => !answered && resolve(false) },
    );
    $("[data-yes]", s.el).onclick = () => {
      answered = true;
      s.close();
      resolve(true);
    };
    $("[data-no]", s.el).onclick = () => {
      answered = true;
      s.close();
      resolve(false);
    };
  });
}

/** Simple string hash (FNV-1a), stable across devices. */
export function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A switch with a name and a line about it. */
export const toggleRow = (k, label, note, on, off = false) =>
  `<button type="button" class="toggle-row" role="switch" aria-checked="${on}" data-k="${k}"${off ? " disabled" : ""}><span><b>${esc(label)}</b><small>${esc(note)}</small></span><i class="toggle" aria-hidden="true"></i></button>`;

/** Deterministic pseudo-random numbers from a seed. */
export function rng(seed) {
  let a = hash(String(seed));
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const isDenied = (e) => e && (e.code === "permission-denied" || /permission/i.test(e.message || ""));

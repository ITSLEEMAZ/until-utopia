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

let toastTimer;
export function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

/* ---------- bottom sheets (centered dialog on wide screens) ---------- */
const stack = [];

export function openSheet(html, { onClose, className = "", label = "" } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `
    <div class="sheet ${className}" role="dialog" aria-modal="true" ${label ? `aria-label="${esc(label)}"` : ""}>
      <button class="sheet-close" data-close aria-label="Close">×</button>
      <div class="sheet-body">${html}</div>
    </div>`;
  const last = document.activeElement;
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
      if (last && last.focus) last.focus({ preventScroll: true });
      onClose && onClose();
    },
  };
  wrap.addEventListener("click", (e) => {
    if (e.target === wrap || e.target.closest("[data-close]")) entry.close();
  });
  stack.push(entry);
  setTimeout(() => $(".sheet-close", wrap).focus({ preventScroll: true }), 30);
  return entry;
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

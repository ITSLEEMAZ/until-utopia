/* Seals (one per letter kind) and stamps (the only reaction). */
import { esc } from "./ui.js";

export const SEALS = {
  now: { fill: "#c0516e", glyph: "♥", name: "open now" },
  date: { fill: "#8a5a3c", glyph: "◷", name: "open on a date" },
  sleep: { fill: "#4b4a7a", glyph: "☾", name: "can't sleep" },
  miss: { fill: "#a3485a", glyph: "✿", name: "miss me" },
  stressed: { fill: "#5f7a5a", glyph: "☘", name: "stressed" },
  birthday: { fill: "#a8812a", glyph: "★", name: "birthday" },
  capsule: { fill: "#3a2e2a", glyph: "∞", name: "time capsule" },
};

/* The "Open when…" kinds. "other" lets the writer type their own. */
export const WHEN = [
  { kind: "sleep", text: "you can't sleep" },
  { kind: "miss", text: "you miss me" },
  { kind: "stressed", text: "you're stressed" },
];

export const STAMPS = [
  { g: "♥", label: "loved it", color: "#c0516e" },
  { g: "★", label: "a star", color: "#a8812a" },
  { g: "✿", label: "made me smile", color: "#5f7a5a" },
  { g: "☾", label: "read at night", color: "#4b4a7a" },
  { g: "⌂", label: "kept it", color: "#8a5a3c" },
];
export const stampColor = (g) => (STAMPS.find((s) => s.g === g) || STAMPS[0]).color;

export function sealHtml(design, size = 40, extra = "") {
  const s = SEALS[design] || SEALS.now;
  return `<span class="seal ${extra}" style="--seal:${s.fill};--size:${size}px" aria-hidden="true"><span>${s.glyph}</span></span>`;
}

/** A stamp pressed on paper. Rotation is stable per letter + glyph. */
export function stampHtml(g, seed = "", small = false) {
  let h = 0;
  for (const c of seed + g) h = (h * 31 + c.charCodeAt(0)) | 0;
  const rot = (Math.abs(h) % 17) - 8;
  const label = esc((STAMPS.find((s) => s.g === g) || {}).label || "");
  return `<span class="stamp${small ? " stamp-sm" : ""}" style="--c:${stampColor(g)};--r:${rot}deg" role="img" title="${label}" aria-label="stamp: ${label}">${esc(g)}</span>`;
}

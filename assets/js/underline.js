/* Underlining a sentence in a letter. Kept as places in the text, never the words:
   letters/{id}.underlines = ["12-48", …], from and to, at most three. A letter can't change once
   it's opened, so the places stay right, and every phone draws the same ones, however it would
   cut the text itself. Only the reader can save them (rules). */
import { esc } from "./ui.js";

export const MAX_LINES = 3;

/* ---------------- where a sentence ends ---------------- */

/* . ! ? … and the Arabic and full-width ones, with what closes them: quotes, brackets, and an
   emoji right after ("Good night! 🌙" is one sentence). Then a space. */
const EMOJI = "(?:\\p{Extended_Pictographic}|\\p{Regional_Indicator}|[\\u{1f3fb}-\\u{1f3ff}\\u200d\\ufe0f\\u20e3])";
const END = new RegExp(`([.!?…؟۔。！？]+)["'”’»)\\]]*(?:\\s*${EMOJI}+)*(?=\\s)`, "gu");
/* A full stop after a title isn't the end, and after these only when no small letter follows. */
const TITLE = /(?:^|[^\p{L}])(?:mr|mrs|ms|dr)$/iu;
const SHORT = /(?:^|[^\p{L}])(?:etc|vs|e\.g|i\.e|a\.m|p\.m)$/iu;
/* Without a full stop for this long, commas will do. */
const LONG = 220;
const SHORTEST = 60;

function cut(line, from, out) {
  const push = (a, b) => {
    while (a < b && /\s/.test(line[a])) a++;
    while (b > a && /\s/.test(line[b - 1])) b--;
    if (a < b) out.push([from + a, from + b]);
  };
  const piece = (a, b) => {
    let start = a;
    if (b - a > LONG)
      for (const m of line.slice(a, b).matchAll(/[,،;؛:](?=\s)/g)) {
        const at = a + m.index + 1;
        if (at - start >= SHORTEST && b - at >= SHORTEST) push(start, at), (start = at);
      }
    push(start, b);
  };
  let start = 0;
  for (const m of line.matchAll(END)) {
    const next = line.slice(m.index + m[0].length).trimStart();
    const before = line.slice(Math.max(0, m.index - 5), m.index);
    if (m[1] === "." && TITLE.test(before)) continue;
    // "so... i waited": the dots are a breath.
    if (/^\p{Ll}/u.test(next) && (/^(?:\.{2,}|…+)$/.test(m[1]) || (m[1] === "." && SHORT.test(before)))) continue;
    piece(start, m.index + m[0].length);
    start = m.index + m[0].length;
  }
  piece(start, line.length);
}

/** The sentences of a letter: [[from, to], …]. A new line always ends one, so a line with no
    full stop at all is one sentence. */
export function sentences(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/[^\n]+/g)) cut(m[0], m.index, out);
  return out;
}

/* ---------------- what's underlined ---------------- */

/** The places that make sense in this text, in order. Anything else is left out without a word. */
export function goodLines(list, text) {
  const t = String(text || "");
  const half = (i) => /[\udc00-\udfff]/.test(t[i] || "") && /[\ud800-\udbff]/.test(t[i - 1] || ""); // inside an emoji
  const out = [];
  for (const v of Array.isArray(list) ? list : []) {
    const m = typeof v === "string" && /^(\d{1,6})-(\d{1,6})$/.exec(v);
    if (!m) continue;
    const [a, b] = [+m[1], +m[2]];
    if (a >= b || b > t.length || half(a) || half(b) || !t.slice(a, b).trim() || t.slice(a, b).includes("\n")) continue;
    if (!out.some(([c, d]) => a < d && c < b)) out.push([a, b]);
  }
  return out.slice(0, MAX_LINES).sort((x, y) => x[0] - y[0]);
}
export const key = ([a, b]) => `${a}-${b}`;

/** The text of a letter as paragraphs, with what's underlined. `tap`: every sentence can be chosen. */
export function letterHtml(text, lines, { tap = false } = {}) {
  const t = String(text || "");
  const marked = goodLines(lines, t);
  const free = tap ? sentences(t).filter(([a, b]) => !marked.some(([c, d]) => a < d && c < b)) : [];
  const spans = [...marked.map((r) => [...r, true]), ...free.map((r) => [...r, false])].sort((x, y) => x[0] - y[0]);
  const br = (s) => esc(s).replace(/\n/g, "<br>");
  let html = "";
  let at = 0;
  let k = 0;
  // Paragraphs as everywhere else: an empty line between them.
  for (const end of [...[...t.matchAll(/\n{2,}/g)].map((m) => [m.index, m.index + m[0].length]), [t.length, t.length]]) {
    html += "<p>";
    for (; k < spans.length && spans[k][1] <= end[0]; k++) {
      const [a, b, on] = spans[k];
      html += `${br(t.slice(at, a))}<span class="sent${on ? " pen" : ""}"${tap ? ` data-s="${a}-${b}"` : ""}>${esc(t.slice(a, b))}</span>`;
      at = b;
    }
    html += `${br(t.slice(at, end[0]))}</p>`;
    at = end[1];
  }
  return html;
}

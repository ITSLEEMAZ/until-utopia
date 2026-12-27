/* A drawing made with a finger: lines of light, and how it's kept, shown and played back.
     a line   { c: ink, w: pen, p: [{ x, y, t }] }   on a sky 100 wide and 140 high;
              t: ms since the point before it (a line's first: since the line before ended)
     kept as  "10<point><point>….21<point>…"   ink, pen, then five signs a point: x x y y t
   So it can draw itself again the way the hand made it. */
export const MAX_ART = 30000; // signs; the rules say the same
export const INKS = [["#efe6d8", "moonlight"], ["#ee9a8e", "rose"], ["#c3aef0", "lilac"], ["#9cc9e8", "blue"]];
export const PENS = [[0.7, "fine"], [1.5, "medium"], [3.2, "wide"]];

const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const UNIT = 29; // steps in one hundredth of the sky's width
const TICK = 20; // ms
const two = (v) => ABC[v >> 6] + ABC[v & 63];
const spot = (v, most) => Math.max(0, Math.min(most * UNIT, Math.round(v * UNIT)));

export function pack(lines) {
  return lines
    .map(({ c, w, p }) => {
      let real = 0;
      let kept = 0;
      return `${c}${w}${p
        .map(({ x, y, t }) => {
          real += t;
          const n = Math.max(0, Math.min(63, Math.round((real - kept) / TICK)));
          kept += n * TICK;
          if (real - kept > TICK) real = kept; // a long rest isn't caught up on
          return two(spot(x, 100)) + two(spot(y, 140)) + ABC[n];
        })
        .join("")}`;
    })
    .join(".");
}
/** Whatever is saved, only what can be drawn. */
export function unpack(art) {
  if (typeof art !== "string" || art.length > MAX_ART) return [];
  const out = [];
  for (const part of art.split(".")) {
    if (!/^[0-3][0-2]([\w-]{5})+$/.test(part)) continue;
    const p = [];
    for (let i = 2; i < part.length; i += 5) {
      const [a, b, c, d, t] = [...part.slice(i, i + 5)].map((s) => ABC.indexOf(s));
      p.push({ x: Math.min(100, (a * 64 + b) / UNIT), y: Math.min(140, (c * 64 + d) / UNIT), t: t * TICK });
    }
    out.push({ c: +part[0], w: +part[1], p });
  }
  return out;
}

/** Fewer points, the same line. Their times are kept: a point left out gives its time to the next. */
export function simpler(p, off = 0.22) {
  if (p.length < 3) return p;
  const keep = new Set([0, p.length - 1]);
  const parts = [[0, p.length - 1]];
  while (parts.length) {
    const [a, b] = parts.pop();
    const [dx, dy] = [p[b].x - p[a].x, p[b].y - p[a].y];
    let far = off;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const u = dx || dy ? Math.max(0, Math.min(1, ((p[i].x - p[a].x) * dx + (p[i].y - p[a].y) * dy) / (dx * dx + dy * dy))) : 0;
      const d = Math.hypot(p[i].x - p[a].x - dx * u, p[i].y - p[a].y - dy * u);
      if (d > far) (far = d), (at = i);
    }
    if (at > 0) keep.add(at), parts.push([a, at], [at, b]);
  }
  let t = 0;
  const out = [];
  p.forEach((q, i) => {
    t += q.t;
    if (keep.has(i)) out.push({ ...q, t }), (t = 0);
  });
  return out;
}

const f = (n) => n.toFixed(2);
/** A soft line through the points. */
export function pathOf(p) {
  if (!p.length) return "";
  if (p.length === 1) return `M${f(p[0].x)} ${f(p[0].y)}l.01 0`;
  let d = `M${f(p[0].x)} ${f(p[0].y)}`;
  for (let i = 1; i < p.length - 1; i++) d += `Q${f(p[i].x)} ${f(p[i].y)} ${f((p[i].x + p[i + 1].x) / 2)} ${f((p[i].y + p[i + 1].y) / 2)}`;
  return d + `L${f(p.at(-1).x)} ${f(p.at(-1).y)}`;
}
/** One line, with its glow. */
export function lineHtml({ c, w, p }, { glow = true } = {}) {
  const d = pathOf(p);
  const one = (width, more = "") => `<path d="${d}" fill="none" stroke="${INKS[c][0]}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${more}/>`;
  return (glow ? one(f(PENS[w][0] * 2.2 + 1.6), ` opacity=".2"`) : "") + one(PENS[w][0]);
}
export const linesHtml = (lines, how) => lines.map((l) => lineHtml(l, how)).join("");

export function edges(lines) {
  const all = lines.flatMap((l) => l.p);
  const [x, y] = [all.map((a) => a.x), all.map((a) => a.y)];
  return { x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) };
}

const REST = 380; // the longest wait between two lines, while it plays
const LONGEST = 14000;
/** Draws it in `g` (an svg group), as it was drawn. Returns a function that stops it. */
export function play(g, lines, done = () => {}) {
  let end = 0;
  const times = lines.map((l, i) => l.p.map((q, k) => (end += k ? q.t : i ? Math.min(q.t, REST) + 60 : 0)));
  const long = Math.max(700, Math.min(LONGEST, end));
  const pace = end / long;
  const NS = "http://www.w3.org/2000/svg";
  const past = g.appendChild(document.createElementNS(NS, "g"));
  const now = g.appendChild(document.createElementNS(NS, "g"));
  const tip = g.appendChild(document.createElementNS(NS, "circle"));
  tip.setAttribute("fill", "#fffaf2");
  let i = 0; // the line it's on
  let start = 0;
  let frame;
  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(frame);
    clearTimeout(late);
    g.innerHTML = linesHtml(lines);
    done();
  };
  const step = (at) => {
    if (over) return;
    start = start || at;
    const t = (at - start) * pace;
    if (at - start >= long) return finish();
    while (i < lines.length && t >= times[i].at(-1)) past.insertAdjacentHTML("beforeend", lineHtml(lines[i++]));
    const [l, when] = [lines[i], times[i]];
    if (l && t >= when[0]) {
      let k = 0;
      while (when[k + 1] <= t) k++;
      const [a, b] = [l.p[k], l.p[k + 1]];
      const u = (t - when[k]) / (when[k + 1] - when[k] || 1);
      const on = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      now.innerHTML = lineHtml({ ...l, p: [...l.p.slice(0, k + 1), on] });
      tip.setAttribute("cx", on.x);
      tip.setAttribute("cy", on.y);
      tip.setAttribute("r", PENS[l.w][0] * 0.5 + 0.7);
    } else now.innerHTML = "";
    frame = requestAnimationFrame(step);
  };
  const late = setTimeout(finish, long + 1500); // also when the page was hidden
  frame = requestAnimationFrame(step);
  return () => {
    over = true;
    cancelAnimationFrame(frame);
    clearTimeout(late);
  };
}

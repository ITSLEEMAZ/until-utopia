/* Where every star sits, and which ones are joined. Everything comes from the
   day and the person, so both phones draw the same sky and nothing ever moves. */
import { S } from "./state.js";
import { rng } from "./ui.js";
import { dayKey } from "./time.js";

const MAX = 200; // stars drawn per person per day
const spots = new Map(); // star doc id -> places so far

/* A person's first star of the day sits beside that day's own spot, his on one
   side and hers on the other. Joined days then stay short lines, even after a year. */
const around = (r) => ({ x: 10 + r() * 80, y: 10 + r() * 118 });

/** A few faint stars behind everything, always the same. */
export function skyBack() {
  const bg = rng("background");
  let html = "";
  for (let i = 0; i < 60; i++) html += `<circle cx="${(bg() * 100).toFixed(2)}" cy="${(bg() * 140).toFixed(2)}" r="${(0.12 + bg() * 0.15).toFixed(2)}" class="bg-star"/>`;
  return html;
}

/** The middle of a day's own spot. */
export const daySpot = (day) => around(rng("spot:" + day));

function firstSpot(day, isNena) {
  const r = rng("spot:" + day);
  const { x, y } = around(r);
  const turn = r() * Math.PI * 2;
  const reach = (3.6 + r() * 2.6) * (isNena ? 1 : -1);
  return { x: x + Math.cos(turn) * reach, y: y + Math.sin(turn) * reach };
}

/** Places for one star doc: [{x, y, size, tw, delay}], the same on every device. */
export function starSpots(s, nenaUid) {
  const n = Math.min(s.count || 0, MAX);
  const saved = spots.get(s.id);
  if (saved && saved.length >= n) return saved.slice(0, n);
  const r = rng(s.id);
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = { size: 0.75 + r() * 0.55, tw: r() < 0.25, x: 2 + r() * 96, y: 2 + r() * 136, delay: r() * 4 };
    if (i === 0) Object.assign(p, firstSpot(s.day, s.by === nenaUid));
    out.push(p);
  }
  spots.set(s.id, out);
  return out;
}

/** One line for each day they both sent a star: [{day, a, b}]. */
export function joinedDays(stars, { mazUid, nenaUid }) {
  const days = new Map();
  for (const s of stars) {
    if (!s.day || !(s.count > 0)) continue;
    const d = days.get(s.day) || {};
    if (s.by === mazUid) d.m = s;
    if (s.by === nenaUid) d.n = s;
    days.set(s.day, d);
  }
  const out = [];
  for (const [day, { m, n }] of [...days].sort((p, q) => (p[0] < q[0] ? -1 : 1))) {
    if (!m || !n) continue;
    // The nearest two, but never so close that the line hides under the stars.
    let best = null;
    for (const a of starSpots(m, nenaUid))
      for (const b of starSpots(n, nenaUid)) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d >= 4 && (!best || d < best.d)) best = { d, a, b };
      }
    if (best) out.push({ day, a: best.a, b: best.b });
  }
  return out;
}

/** Have both of them sent a star today? */
export function metToday() {
  const today = dayKey();
  const sent = (uid) => S.stars.some((s) => s.day === today && s.by === uid && s.count > 0);
  return sent(S.p.mazUid) && sent(S.p.nenaUid);
}

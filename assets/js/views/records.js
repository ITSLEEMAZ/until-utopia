/* Records: Side B (her Feb 2027 birthday record), Side C (the mailbox), Side A, and our sky. */
import { S, addStar, totalStars, birthdayAt, birthdayOpen, launchAt, toDate, readOpened } from "../state.js";
import { $, $$, esc, buzz, toast, rng, reduceMotion } from "../ui.js";
import { until, fmtLong, fmtKey, dayKey, addDays } from "../time.js";
import { db, doc, getDoc } from "../fb.js";
import { NAMES } from "../config.js";
import { loadTeaser } from "../teaser.js";
import { starSpots, joinedDays, daySpot } from "../sky.js";
import { herOpened } from "../herlines.js";

let root;
let page = "";
let timer = null;

export function mount(el, ctx) {
  root = el;
  page = (ctx.arg && ctx.arg[0]) || "";
  clearInterval(timer);
  if (page === "sky") return sky();
  if (page === "birthday") return birthday();
  if (page === "side-c") return sideC();
  list();
}
export function unmount() {
  clearInterval(timer);
}
export function update(what) {
  if (page === "sky" && what === "stars") return paintStars();
  if (page === "" && (what === "stars" || what === "settings" || what === "letters")) return list();
  if (page === "birthday" && what === "settings") return birthday();
}

const back = (href = "#/records", label = "Records") => `<a class="back" href="${href}">← ${esc(label)}</a>`;

function bdayLine() {
  if (birthdayOpen()) return "open now ★";
  const b = birthdayAt();
  if (!b) return "sealed in gold · opens in February";
  const d = Math.ceil(until(b).ms / 864e5);
  return d <= 1 ? "sealed in gold · opens at midnight" : `sealed in gold · opens in ${d} days`;
}

function list() {
  const sideCLetters = S.letters.filter((l) => toDate(l.createdAt) >= launchAt()).length;
  const who = S.p.isNena ? "Your" : `${S.p.other}'s`;
  root.innerHTML = `
    <header class="top"><h1 class="page-title">Records</h1></header>
    <a class="record record-gold${birthdayOpen() ? " open" : ""}" href="#/birthday">
      <span class="disc disc-gold" aria-hidden="true"><span>B</span></span>
      <span class="record-text"><b>Side B · Feb 2027</b><small>${who} birthday record · ${esc(bdayLine())}</small></span>
    </a>
    <a class="record" href="#/side-c">
      <span class="disc" aria-hidden="true"><span>C</span></span>
      <span class="record-text"><b>Side C · 2027</b><small>the mailbox · ${sideCLetters} letter${sideCLetters === 1 ? "" : "s"} so far</small></span>
    </a>
    <a class="record" href="archive/2025/">
      <span class="disc" aria-hidden="true"><span>A</span></span>
      <span class="record-text"><b>Side A · Feb 2026</b><small>${S.p.isNena ? "your" : "her"} last birthday record</small></span>
    </a>
    <a class="record" href="#/sky">
      <span class="disc disc-sky" aria-hidden="true"><span>✦</span></span>
      <span class="record-text"><b>Our sky</b><small>${totalStars()} star${totalStars() === 1 ? "" : "s"}</small></span>
    </a>`;
}

/* ---------------- Side C so far ---------------- */

async function sideC() {
  const start = dayKey(launchAt());
  const today = dayKey();
  const letters = S.letters.filter((l) => toDate(l.createdAt) >= launchAt());
  const done = S.someday.filter((i) => i.doneAt).length;
  root.innerHTML = `
    ${back()}
    <h1 class="page-title">Side C · 2027</h1>
    <p class="muted">Filling up as we go.</p>
    <div class="facts">
      <div><b>${letters.length}</b><small>letter${letters.length === 1 ? "" : "s"}</small></div>
      <div><b>${totalStars()}</b><small>star${totalStars() === 1 ? "" : "s"}</small></div>
      <div><b>${done}</b><small>someday${done === 1 ? "" : "s"} done</small></div>
    </div>
    <h2 class="section-title">The lines so far</h2>
    <div id="lines" class="lines"><p class="muted small">…</p></div>`;
  const keys = [];
  for (let k = today; k >= start && keys.length < 366; k = addDays(k, -1)) keys.push(k);
  const out = [];
  const one = (col, k, by) =>
    (k === today ? readOpened : getDoc)(doc(db, col, k)) // today's may have opened just now
      .then((s) => (s.exists() ? [k, s.data().text, by] : null))
      .catch(() => null);
  // Hers: she can list her own, he asks day by day (only days that have come).
  const { mazUid, nenaUid } = S.p;
  const opened = S.p.isNena && keys.length ? new Map((await herOpened(start, today).catch(() => [])).map((l) => [l.day, l.text])) : null;
  const hers = (k) => (opened ? (opened.has(k) ? [k, opened.get(k), nenaUid] : null) : one("herLines", k, nenaUid));
  for (let i = 0; i < keys.length; i += 20) {
    const chunk = keys.slice(i, i + 20);
    const got = await Promise.all(chunk.flatMap((k) => [one("lines", k, mazUid), hers(k)]));
    out.push(...got.filter(Boolean));
    if (page !== "side-c") return;
  }
  const box = $("#lines", root);
  if (box)
    box.innerHTML = out.length
      ? out.map(([k, t, by]) => `<p class="past-line"><small>${esc(fmtKey(k))} · from ${by === S.user.uid ? "you" : esc(S.p.other)}</small>${esc(t)}</p>`).join("")
      : `<p class="muted small">The first one comes at midnight on ${esc(fmtKey(start))}.</p>`;
}

/* ---------------- our sky ---------------- */

let joined = null; // days already drawn, so only a new meeting is drawn in

function sky() {
  joined = null;
  root.innerHTML = `
    ${back()}
    <div class="sky-wrap">
      <svg class="sky" id="sky" viewBox="0 0 100 140" role="img" aria-label="Our sky"></svg>
      <p class="sky-hint">tap the sky to add a star</p>
    </div>
    <div class="sky-legend">
      <span><i class="dot dot-n"></i>${S.p.isNena ? "yours" : S.p.other + "'s"}</span>
      <span><i class="dot dot-m"></i>${S.p.isMaz ? "yours" : S.p.other + "'s"}</span>
      <span id="sky-first" hidden><i class="dot dot-first"></i>first night</span>
      <span id="sky-total" class="meta"></span>
    </div>`;
  paintStars();
  $("#sky", root).addEventListener("pointerdown", async (e) => {
    const svg = e.currentTarget;
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100;
    const y = ((e.clientY - r.top) / r.height) * 140;
    if (!reduceMotion()) {
      const ring = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      ring.setAttribute("cx", x);
      ring.setAttribute("cy", y);
      ring.setAttribute("r", "1");
      ring.setAttribute("class", "ripple");
      svg.appendChild(ring);
      setTimeout(() => ring.remove(), 800);
    }
    buzz(8);
    try {
      await addStar(1);
    } catch {
      toast("The star didn't go through.");
    }
  });
}

function paintStars() {
  const svg = $("#sky", root);
  if (!svg) return;
  const nena = S.p.nenaUid;
  let html = "";
  // a few faint background stars, always the same
  const bg = rng("background");
  for (let i = 0; i < 60; i++) html += `<circle cx="${(bg() * 100).toFixed(2)}" cy="${(bg() * 140).toFixed(2)}" r="${(0.12 + bg() * 0.15).toFixed(2)}" class="bg-star"/>`;
  // days they both sent a star: one thin line, behind the stars
  const lines = joinedDays(S.stars, S.p);
  // A full sky has smaller stars, so its lines can still be seen. Nothing moves.
  const scale = Math.min(1, Math.max(0.5, Math.sqrt(300 / Math.max(1, totalStars()))));
  for (const { day, a, b } of lines) {
    const fresh = joined && !joined.has(day) && !reduceMotion() ? " draw" : "";
    html += `<line x1="${a.x.toFixed(2)}" y1="${a.y.toFixed(2)}" x2="${b.x.toFixed(2)}" y2="${b.y.toFixed(2)}" pathLength="1" class="joined${fresh}"/>`;
  }
  if (S.starsLoaded) joined = new Set(lines.map((l) => l.day));
  const sorted = [...S.stars].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const s of sorted) {
    const cls = s.by === nena ? "star-n" : "star-m";
    for (const p of starSpots(s, nena))
      html += `<circle cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="${(p.size * scale).toFixed(2)}" class="${cls}${p.tw ? " tw" : ""}" style="animation-delay:${p.delay.toFixed(2)}s"/>`;
  }
  // The first night: one ring around that day's spot, named under the sky.
  const first = dayKey(launchAt());
  const lit = S.stars.some((s) => s.day === first && s.count > 0);
  if (lit) {
    const c = daySpot(first);
    html += `<circle cx="${c.x.toFixed(2)}" cy="${c.y.toFixed(2)}" r="8.6" class="first-ring"/>`;
  }
  svg.innerHTML = html;
  const cap = $("#sky-first", root);
  if (cap) cap.hidden = !lit;
  const t = $("#sky-total", root);
  const n = totalStars();
  if (t) t.textContent = `${n} star${n === 1 ? "" : "s"}`;
}

/* ---------------- Side B: the birthday record ---------------- */

function teaserHtml(t) {
  const titles = t.titles.length
    ? `<ol class="teaser-list">${t.titles
        .map((x, i) => `<li><span>${String(i + 1).padStart(2, "0")}</span>${esc(x)}<i aria-hidden="true">sealed</i></li>`)
        .join("")}${t.hiddenTrack ? `<li class="teaser-hidden"><span>??</span>and one hidden track</li>` : ""}</ol>`
    : `<p class="muted small">The tracklist is still being pressed.</p>`;
  const hints = t.hints.length
    ? t.hints
        .map((h, i) => `<div class="hint${i === 0 ? " hint-new" : ""}"><small>${esc(fmtKey(h.day))}${i === 0 ? " · newest" : ""}</small><p>${esc(h.text)}</p></div>`)
        .join("")
    : `<p class="muted small">No hints yet.</p>`;
  return `
    <section class="teaser">
      <h2 class="section-title">The tracklist</h2>
      ${titles}
      <h2 class="section-title">Hints</h2>
      ${hints}
      ${t.next ? `<p class="muted small">Next hint: ${esc(fmtKey(t.next))}, at midnight.</p>` : ""}
    </section>`;
}

async function birthday() {
  const open = birthdayOpen();
  const who = S.p.isNena ? "Your" : `${S.p.other}'s`;
  const b = birthdayAt();
  if (open && S.p.isNena) {
    root.innerHTML = `
      ${back()}
      <div class="bday-locked bday-open">
        <div class="disc disc-gold disc-big spinning" aria-hidden="true"><span>B</span></div>
        <p class="meta">Side B · Feb 2027</p>
        <h1 class="title">Happy birthday, ${esc(NAMES.nena)}</h1>
        <p class="muted">Your birthday record is open.</p>
        <a class="btn btn-primary btn-block" href="side-b/">Play Side B</a>
      </div>`;
    return;
  }
  root.innerHTML = `
    ${back()}
    <div class="bday-locked">
      <div class="disc disc-gold disc-big${open ? "" : " sealed"}" aria-hidden="true"><span>B</span></div>
      <p class="meta">Side B · Feb 2027 · ${open ? "open" : "sealed in gold"}</p>
      <h1 class="page-title">${who} birthday record</h1>
      ${
        open
          ? `<p class="muted">It's open. ${esc(S.p.other)} can play it now.</p>`
          : b
            ? `<div class="countdown countdown-gold" id="bcd">
                <div><b data-u="d">0</b><small>days</small></div>
                <div><b data-u="h">0</b><small>hrs</small></div>
                <div><b data-u="m">0</b><small>min</small></div>
              </div>
              <p class="muted">Opens at midnight on ${esc(fmtLong(b))}.</p>`
            : `<p class="muted">It opens by itself at midnight on ${S.p.isNena ? "your" : "her"} birthday, in February.</p>`
      }
      ${
        S.p.isMaz
          ? `<a class="btn btn-quiet" href="side-b/">Preview Side B</a><p class="muted small">Only you can open it early. Contents, hints and the unlock switch are in the <a class="link" href="#/admin">admin sheet</a>.</p>`
          : ""
      }
    </div>
    <div id="teaser"><p class="muted small">…</p></div>`;
  if (b && !open) {
    const units = Object.fromEntries($$("#bcd [data-u]", root).map((e) => [e.dataset.u, e]));
    const tick = () => {
      const u = until(b);
      if (u.ms <= 0) {
        clearInterval(timer);
        return birthday();
      }
      units.d.textContent = u.d;
      units.h.textContent = u.h;
      units.m.textContent = u.m;
    };
    tick();
    timer = setInterval(tick, 15000);
  }
  const t = await loadTeaser();
  const box = $("#teaser", root);
  if (box && page === "birthday") box.innerHTML = teaserHtml(t);
}

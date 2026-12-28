/* Home: today's song, a waiting letter, today's line, stars, birthday, the light. */
import { S, picksFor, setSongs, totalStars, birthdayAt, birthdayOpen, launchAt, toDate } from "../state.js";
import { $, $$, esc, toast, keepFocus, store } from "../ui.js";
import { moon, until, fmtWhen, dayKey, addDays } from "../time.js";
import { queueCard, pickSongs } from "../songs.js";
import { todaysQueue } from "../daily.js";
import { sealHtml } from "../seals.js";
import { openLetter, letterCondition, isReady } from "./letters.js";
import { loadTeaser } from "../teaser.js";
import { metToday } from "../sky.js";
import { starSheet } from "../starsky.js";
import { lineSheet } from "../herlines.js";
import { suggestSheet, newSuggestion } from "../suggestions.js";
import { newsHtml } from "../news.js";
import { isFirstNight, postmark } from "../firstnight.js";
import { doorHour } from "../door.js";
import { installSheet } from "./launch.js";
import { canInstall } from "../device.js";
import { canAsk, notificationsSheet } from "../push.js";
import { mountSky, drawToday, drawWords } from "./shapes.js";
import { skyTime } from "../shapes.js";
import { setSongsOn } from "../daily.js";
import { pickFor } from "./dailysongs.js";
import { SHAPES } from "../config.js";

let hintNote = { day: "", fresh: false };
async function checkHint() {
  const today = dayKey();
  if (hintNote.day === today) return;
  hintNote.day = today;
  try {
    const t = await loadTeaser();
    const newest = t.hints[0];
    hintNote.fresh = !!newest && newest.day > addDays(today, -7);
  } catch {
    hintNote.fresh = false;
  }
  const el = document.getElementById("bday-count");
  if (el) el.innerHTML = bdayCount();
}

let root;
let ctx;
let timer;

export function mount(el, c) {
  root = el;
  ctx = c;
  render();
  checkHint();
  clearInterval(timer);
  let open = birthdayOpen();
  timer = setInterval(() => {
    // Her birthday came while Home was open: the gift card belongs here now.
    if (open !== (open = birthdayOpen())) return render();
    paintDoor();
    const b = $("#bday-count", root);
    if (b) b.innerHTML = bdayCount();
  }, 30000);
}
export function unmount() {
  clearInterval(timer);
}
export function update(what) {
  // Small changes update in place, so a tapped star keeps its little jump.
  if (what === "stars" || what === "presence") {
    const n = $("#star-total", root);
    if (n) n.textContent = starTotal();
    const met = $("#met", root);
    if (met) met.textContent = metLine();
    const l = $("#light", root);
    if (l) l.innerHTML = lightLine();
    return paintNews();
  }
  if (what === "whys") return; // shown in the player, not here
  if (what === "suggestions") return paintDot();
  if (what === "shapes") return paintDraw(), skyPaint();
  render();
}

/* What the other drew in the sky. One element for the whole day: Home is drawn
   again often, and this shouldn't ask again each time. */
let skyBox = null;
let skyPaint = () => {};
function paintSky() {
  const place = $("#home-sky", root);
  if (!place) return;
  const key = S.user.uid + dayKey() + skyTime();
  if (skyBox && skyBox.dataset.key === key) return place.append(skyBox);
  skyBox = document.createElement("div");
  skyBox.dataset.key = key;
  place.append(skyBox);
  skyPaint = mountSky(skyBox, { card: true }) || (() => {});
}
function paintDraw() {
  const b = $("#draw-words", root);
  if (b) b.innerHTML = drawWords();
}

/* In the last hour Maz can go and wait at the door too. */
function paintDoor() {
  const el = $("#door", root);
  if (!el) return;
  const on = S.p.isMaz && doorHour();
  if (on === !!el.firstChild) return;
  el.innerHTML = on ? `<button class="link" id="wait-door">wait at the door</button>` : "";
  if (on) $("#wait-door", el).onclick = ctx.door;
}

function paintDot() {
  const b = $("#open-settings", root);
  if (!b) return;
  const on = newSuggestion();
  b.classList.toggle("has-new", on);
  b.setAttribute("aria-label", on ? "Settings, something new" : "Settings");
}

/* Only ever said when it happened: one star alone shows nothing. */
const metLine = () => (metToday() ? "your stars met today" : "");

const starTotal = () => (totalStars() ? `${totalStars()} star${totalStars() === 1 ? "" : "s"} in our sky` : "our sky");

function paintNews() {
  const box = $("#news", root);
  if (!box) return;
  box.innerHTML = newsHtml();
  $$("[data-letter]", box).forEach((b) => (b.onclick = () => openLetter(b.dataset.letter)));
  $$("[data-stars]", box).forEach((b) => (b.onclick = () => starSheet({ arrive: Number(b.dataset.stars) })));
}

/* On her birthday the record moves to the top, until it's been played. */
function giftCard() {
  if (!S.p.isNena || !birthdayOpen()) return "";
  try {
    if (localStorage.getItem("b2b-sideb:seen")) return "";
  } catch {}
  return `<a class="card gift-card" href="side-b/">
    <span class="disc disc-gold" aria-hidden="true"><span>B</span></span>
    <span class="letter-card-text"><span class="meta">happy birthday</span><span class="letter-card-title">Your record is here</span><span class="meta">tap to unwrap it</span></span>
  </a>`;
}

function waitingLetter() {
  const now = new Date();
  const mine = S.letters.filter((l) => l.to === S.user.uid && !l.openedAt);
  const ready = mine.filter((l) => isReady(l, now) && l.condition !== "when");
  if (ready.length) return { l: ready[0], kind: "ready", more: ready.length - 1 };
  const upcoming = mine
    .filter((l) => l.condition === "date")
    .sort((a, b) => toDate(a.opensAt) - toDate(b.opensAt));
  if (upcoming.length) return { l: upcoming[0], kind: "soon" };
  const when = mine.filter((l) => l.condition === "when");
  if (when.length) return { l: when[0], kind: "when", more: when.length - 1 };
  return null;
}

function letterCard() {
  if (!S.lettersLoaded) return `<div class="card card-quiet"><p class="muted">checking the mailbox…</p></div>`;
  const w = waitingLetter();
  if (!w) return `<div class="card card-quiet calm"><p>No new letters today.</p><p class="muted">The sky's still here.</p></div>`;
  const { l, kind } = w;
  const head = kind === "ready" ? `A letter is waiting` : kind === "soon" ? `A letter is on its way` : `For when you need it`;
  const more = w.more > 0 ? `<span class="meta"> · and ${w.more} more</span>` : "";
  return `
    <button class="card letter-card" data-letter="${esc(l.id)}">
      ${sealHtml(l.sealDesign || l.sealKind, 44)}
      <span class="letter-card-text">
        <span class="meta">${head}${more}</span>
        <span class="letter-card-title">${esc(l.title || "a letter")}</span>
        <span class="meta">${esc(letterCondition(l))}</span>
      </span>
    </button>`;
}

function songCard() {
  const today = dayKey();
  const queue = todaysQueue();
  const hers = S.today === today && !!(S.songOfDay && S.songOfDay.song);
  const from = (by) => (!by.length ? "from our songs" : by.length > 1 ? "you both picked it" : (by[0] === "N") === S.p.isNena ? "your pick" : `${S.p.other}'s pick`);
  // Something from each of them.
  const both = (q) => q.length > 1 && ["M", "N"].every((w) => q.some((x) => x.by.includes(w)));
  const label = queue && queue.length && `${queue.length > 1 ? "today's songs" : "today's song"} · ${both(queue) ? "from both of you" : from(queue[0].by)}`;
  const pick = S.p.isNena
    ? `<button class="link small" id="pick-song">${hers ? "change today's songs" : "pick today's songs"}</button>`
    : `<button class="link small" id="pick-song">${setSongsOn(today).length ? "change today's songs" : "pick today's songs"}</button>`;
  return `<section class="block">${
    queue && !queue.length ? `<div class="card card-quiet"><p class="muted">No song for today yet.</p></div>` : queue ? queueCard(queue, label, { mark: isFirstNight(today) ? postmark() : "" }) : `<div class="card card-quiet"><p class="muted">finding today's song…</p></div>`
  }${pick}</section>`;
}

function lineBlock() {
  if (S.line === undefined || S.herLine === undefined) return "";
  if (S.p.isMaz && S.herLine && S.herLine.text) {
    return `<section class="block today-line"><p class="meta">today's line</p><p class="line-text">${esc(S.herLine.text)}</p><p class="hand sig">— ${S.p.otherHtml}</p></section>`;
  }
  const leave = S.p.isNena ? `<button class="link small" id="leave-line">leave ${S.p.otherHtml} a line</button>` : "";
  if (S.line && S.line.text) {
    return `<section class="block today-line"><p class="meta">today's line</p><p class="line-text">${esc(S.line.text)}</p>${
      S.p.isNena ? `<p class="hand sig">— ${S.p.otherHtml}</p>` : ""
    }${leave}</section>`;
  }
  if (S.p.isMaz) {
    return `<section class="block today-line"><p class="meta">today's line</p><p class="muted">No line for today yet. <a class="link" href="#/admin">Add one</a>.</p></section>`;
  }
  return `<section class="block">${leave}</section>`;
}

function bdayCount() {
  const hint = !birthdayOpen() && hintNote.fresh ? `<small class="bday-hint">✦ a new hint is waiting</small>` : "";
  return bdayCountBase() + hint;
}

function bdayCountBase() {
  const who = S.p.isNena ? "your" : `${S.p.otherHtml}'s`;
  if (birthdayOpen()) return `<b class="gold">★ open</b><small>${who} birthday record</small>`;
  const b = birthdayAt();
  if (!b) return `<b class="gold">sealed</b><small>${who} birthday record · opens in February</small>`;
  const days = Math.ceil(until(b).ms / 864e5);
  return days > 1
    ? `<b class="gold">${days}</b><small>days until ${who} birthday record opens</small>`
    : `<b class="gold">tonight</b><small>${who} birthday record opens at midnight</small>`;
}

function lightLine() {
  const o = S.presence[S.p.otherUid];
  if (o && o.day === dayKey()) {
    return `<p class="light"><span class="window lit" aria-hidden="true"></span>${S.p.face(S.p.otherUid)}<span>${S.p.otherHtml} stopped by today</span></p>`;
  }
  return "";
}

const render = () => keepFocus(root, draw);
function draw() {
  const m = moon();
  const preLaunch = Date.now() < launchAt();
  root.innerHTML = `
    <header class="top">
      <p class="eyebrow">Side C · 2027 <span class="moon" title="${esc(m.name)}" aria-label="${esc(m.name)}">${m.glyph}</span></p>
      <button class="icon-btn" id="open-settings" aria-label="Settings">⚙</button>
    </header>
    <div class="hello">${S.p.face(S.p.uid, "face-hello")}<h1 class="greeting">Dear ${S.p.meHtml},</h1></div>
    ${
      preLaunch && S.p.isMaz
        ? `<p class="banner">${S.p.otherHtml} sees the countdown until ${esc(fmtWhen(launchAt()))}, 00:00. You can set things up now: <a class="link" href="#/admin">admin sheet</a>.</p>`
        : ""
    }
    <div id="door" class="door-link"></div>
    ${SHAPES ? `<div id="home-sky" class="home-sky"></div>` : ""}
    ${giftCard()}
    <div id="news"></div>
    ${songCard()}
    <section class="block">${letterCard()}</section>
    ${lineBlock()}
    <section class="two-up">
      <div class="card star-card">
        <button class="star-tap" id="star-tap" aria-label="Send a star: thinking of you">✦</button>
        <p class="small">send ${S.p.otherHtml} a star</p>
        <a class="meta link-quiet" href="#/sky" id="star-total">${starTotal()}</a>
        <p class="met" id="met" aria-live="polite">${metLine()}</p>
      </div>
      <a class="card bday-card" href="#/birthday">
        <span class="bday-seal" aria-hidden="true">★</span>
        <span id="bday-count" class="bday-count">${bdayCount()}</span>
      </a>
    </section>
    ${SHAPES ? `<button class="card draw-card" id="draw"><span class="draw-mark" aria-hidden="true">✎&#xFE0E;</span><span id="draw-words">${drawWords()}</span></button>${skyTime() ? `<p class="muted small draw-note">Each one opens at midnight, on the night you choose. When ${S.p.otherHtml} draws for you, it shows up here on its night.</p>` : ""}` : ""}
    <div id="light">${lightLine()}</div>
    ${
      canInstall() && !store.get("install-hidden", false)
        ? `<div class="card card-quiet install"><button class="link" id="install">Keep this on your Home Screen</button><button class="player-close" id="install-x" aria-label="Hide this">×</button></div>`
        : ""
    }
    ${
      canAsk() && !store.get("bell-hidden", false)
        ? `<div class="card card-quiet install" id="bell-card"><button class="link" id="bell">Let me know when something arrives</button><button class="player-close" id="bell-x" aria-label="Hide this">×</button></div>`
        : ""
    }
    <p class="meaning meaning-small"><b>until utopia</b>: everything we keep here, until we get to ours.</p>
    ${S.p.isNena ? `<p class="suggest-link"><button class="link small" id="suggest">suggest something for this place</button></p>` : ""}
  `;
  $("#open-settings", root).onclick = ctx.settings;
  if ($("#suggest", root)) $("#suggest", root).onclick = () => suggestSheet();
  paintDot();
  paintDoor();
  paintSky();
  if ($("#bell", root)) {
    $("#bell", root).onclick = () => notificationsSheet(() => !canAsk() && $("#bell-card", root)?.remove());
    $("#bell-x", root).onclick = () => {
      store.set("bell-hidden", true);
      $("#bell-card", root).remove();
    };
  }
  if ($("#install", root)) {
    $("#install", root).onclick = installSheet;
    $("#install-x", root).onclick = () => {
      store.set("install-hidden", true);
      $("#install", root).closest(".install").remove();
    };
  }
  const card = $(".letter-card[data-letter]", root);
  if (card) card.onclick = () => openLetter(card.dataset.letter);
  if ($("#leave-line", root)) $("#leave-line", root).onclick = lineSheet;
  if ($("#draw", root)) $("#draw", root).onclick = () => drawToday(paintDraw);
  const pick = $("#pick-song", root);
  if (pick && S.p.isMaz) pick.onclick = () => pickFor(dayKey(), { sure: true }).then(() => root.isConnected && render());
  else if (pick) {
    pick.onclick = async () => {
      if (pick.ariaBusy) return;
      const day = dayKey();
      pick.ariaBusy = "true"; // not disabled: it keeps the focus, to come back to
      let picked;
      try {
        picked = await picksFor(day);
      } catch {
        return toast(navigator.onLine ? "That didn't work. Try again." : "No connection right now. Try again when you're back online.");
      } finally {
        pick.ariaBusy = null;
      }
      pickSongs({
        title: "Today's songs",
        picked,
        draft: day,
        save: async (songs) => {
          const ok = await setSongs(dayKey(), songs);
          toast(!ok ? "That didn't save. Try again when you're online." : !songs.length ? "Today's song comes by itself" : songs.length > 1 ? "Today's songs are set" : "Today's song is set");
          if (ok && root.isConnected) render();
          return ok;
        },
      });
    };
  }
  $("#star-tap", root).onclick = () => starSheet();
  paintNews();
}

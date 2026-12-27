/* The wait and the opening: countdown screen, the midnight moment, and the
   "keep it on your Home Screen" help. Nothing personal in here (public repo). */
import { S, onChange, launchAt, serverNow, picksFor, setSongs } from "../state.js";
import { $, $$, esc, buzz, openSheet, reduceMotion, toast } from "../ui.js";
import { until, dayKey, midnightOf, fmtKey } from "../time.js";
import { queueCard, pickSongs } from "../songs.js";
import { starSheet } from "../starsky.js";
import { recSong } from "../recordings.js";
import { todaysQueue } from "../daily.js";
import { remark } from "../player.js";
import { metToday } from "../sky.js";
import { lineSheet, linesWaiting } from "../herlines.js";
import { doorHour, openDoor } from "../door.js";
import { sealHtml } from "../seals.js";
import { paintDoorNote } from "./doornote.js";
import { mountSky, shapeNote, shapesSheet } from "./shapes.js";
import { skyTime, nights, mine as myShapes } from "../shapes.js";
import { canInstall, insideOtherApp } from "../device.js";
import { canAsk, notificationsSheet, pushReady } from "../push.js";

/* One small clue a day, by days left. A higher number of days shows the first. */
const CLUES = [
  "tonight.",
  "everything is sealed. nothing is late.",
  "one thing in here stays shut until the last day of the year.",
  "one thing in here stays shut until february.",
  "there's a sky. you've been filling it.",
  "there's a list in here that takes years to finish.",
  "one line, every midnight.",
  "you get to choose the songs.",
  "some things inside only open when you need them.",
  "it isn't a chat. nothing in here is waiting for a reply.",
  "every record has two sides. this one is the third.",
];

const daysLeft = () => Math.max(0, Math.round((midnightOf(dayKey(launchAt())) - midnightOf(dayKey())) / 864e5));

const turntable = (letter = "C") => `
  <div class="deck" aria-hidden="true">
    <div class="record-art"><span>${letter}</span></div>
    <svg class="arm" viewBox="0 0 60 190"><circle cx="38" cy="18" r="13" /><circle cx="38" cy="18" r="4.5" class="arm-pin" /><path d="M38 18 L38 128 L22 160" /><rect x="13" y="156" width="14" height="22" rx="2" transform="rotate(26 20 167)" /></svg>
  </div>`;

const maz = () => S.p.htmlOf(S.p.mazUid);
/* One thing to do: its name, and a line that says what it does (filled in by mountWait). */
const waitRow = (id, mark, name) => `
  <button class="wait-row" id="${id}">
    <span class="wait-mark" aria-hidden="true">${mark}</span>
    <span class="wait-text"><b>${name}</b><small id="${id}-text"></small></span>
    <span class="wait-go" aria-hidden="true">›</span>
  </button>`;

/** The countdown. Calls onOpen() once the moment comes. Returns a stop function.
    `back` + `backLabel`: Maz is looking (a preview), or with `door`, waiting too. */
export function mountCountdown(el, { onOpen, settings, back, backLabel = "back to the admin sheet", door = !back }) {
  const left = daysLeft();
  const clue = (n) => CLUES[Math.min(n, CLUES.length - 1)];
  const earlier = [];
  for (let n = left + 1; n < CLUES.length; n++) earlier.push(clue(n));
  const todo = !(back && door); // Maz waiting at the door has nothing to do here
  const opens = fmtKey(dayKey(launchAt()));
  el.innerHTML = `
    <div class="center-stack launch">
      <header class="top cd-top">
        <p class="eyebrow">Until Utopia<span class="door" id="cd-door" role="img" hidden></span></p>
        <button class="icon-btn" id="cd-settings" aria-label="Settings">⚙</button>
      </header>
      ${back ? `<button class="link small" id="cd-back">← ${esc(backLabel)}</button>` : ""}
      <div class="door-note hand" id="cd-note" hidden></div>
      <div id="cd-sky" hidden></div>
      <button class="deck-btn" id="deck" aria-label="Spin the record">${turntable()}</button>
      <h1 class="title" id="cd-title">Our mailbox opens in</h1>
      <div class="countdown" id="cd" role="timer" aria-live="off">
        <div><b data-u="d">0</b><small>days</small></div>
        <div><b data-u="h">0</b><small>hrs</small></div>
        <div><b data-u="m">0</b><small>min</small></div>
        <div><b data-u="s">0</b><small>sec</small></div>
      </div>
      <b class="last-ten" id="cd-ten" hidden></b>
      <p class="cd-intro">A place for the two of us, with letters, songs and a sky we share. It opens at midnight, as ${esc(opens).replace(" ", "&nbsp;")} begins.${todo ? " Until then, there are a few small things to do here." : ""}</p>
      ${canAsk() && !back ? `<button class="btn btn-primary btn-block cd-main" id="cd-bell">Let me know when it opens</button>` : ""}
      ${canInstall() || back ? `<button class="btn ${back ? "btn-quiet" : "btn-primary"} btn-block cd-main" id="cd-install"><span>Keep it on your phone${pushReady() ? `<small>then it can let you know when it opens</small>` : ""}</span></button>` : ""}
      ${todo ? `<section class="wait" aria-labelledby="wait-title">
        <h2 class="section-title" id="wait-title">While you wait</h2>
        <div class="card wait-list">
          ${waitRow("w-star", "✦", `Send ${maz()} a star`)}
          ${waitRow("w-line", "✎&#xFE0E;", `Leave ${maz()} a line`)}
          ${waitRow("w-song", "♪", `Choose songs for ${esc(opens)}`)}
          ${skyTime() && nights().length ? waitRow("w-sky", "✧", `Draw ${maz()} something`) : ""}
        </div>
      </section>` : ""}
      <div id="cd-mail" class="cd-mail"></div>
      <div class="cd-song" id="cd-song"></div>
      <section class="clue">
        <p class="meta">a clue for today, about what's inside</p>
        <p class="hand">${esc(clue(left))}</p>
        ${earlier.length ? `<details class="clue-old"><summary>earlier clues</summary>${earlier.map((c) => `<p>${esc(c)}</p>`).join("")}</details>` : `<p class="muted small">a new one every midnight</p>`}
      </section>
      <a class="card wait-row cd-side-a" href="archive/2025/">
        <span class="side-a-disc" aria-hidden="true">A</span>
        <span class="wait-text"><b>Play Side A</b><small>${todo ? "Your" : "Her"} birthday record from February 2026. It's open now.</small></span>
        <span class="wait-go" aria-hidden="true">›</span>
      </a>
      <div class="meaning">
        <p><b>utopia</b> <i>(noun)</i></p>
        <p>a perfect place.</p>
        <p><b>until utopia</b>: everything we keep here, until we get to ours.</p>
      </div>
    </div>`;

  $("#cd-settings", el).onclick = settings;
  if ($("#cd-back", el)) $("#cd-back", el).onclick = back;
  if ($("#cd-install", el)) $("#cd-install", el).onclick = installSheet;
  const bell = $("#cd-bell", el);
  if (bell) bell.onclick = () => notificationsSheet(() => (bell.hidden = !canAsk()));
  const deck = $("#deck", el);
  deck.onclick = () => {
    buzz(10);
    deck.classList.toggle("on");
  };

  // The real envelopes already in the box, still sealed.
  const paintMail = () => {
    const box = $("#cd-mail", el);
    if (!box) return;
    const mail = S.letters.filter((l) => l.to === S.p.nenaUid && !l.openedAt);
    const n = mail.length;
    box.innerHTML = n
      ? `<div class="cd-envelopes">${mail
          .slice(0, 4)
          .map((l) => `<button class="mini-env" aria-label="A sealed letter"><svg viewBox="0 0 60 40" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0 L30 24 L60 0" /></svg>${sealHtml(l.sealDesign || l.sealKind, 22)}</button>`)
          .join("")}</div>
         <p class="muted small">${n === 1 ? "one sealed letter is" : `${n} sealed letters are`} already in the box</p>`
      : "";
    $$(".mini-env", box).forEach(
      (b) =>
        (b.onclick = () => {
          buzz(12);
          b.classList.remove("nudge");
          void b.offsetWidth;
          b.classList.add("nudge");
          toast("still sealed");
        }),
    );
  };
  paintMail();
  // Tonight's drawing, if there is one, has its own note: that one shows instead, once it's watched.
  let tonight = back ? null : undefined; // undefined: not known yet, or it still waits to be watched
  const paintNote = () => (tonight === undefined ? ($("#cd-note", el).hidden = true) : paintDoorNote($("#cd-note", el), shapeNote(tonight)));
  let again = () => {};
  if (!back)
    again = mountSky($("#cd-sky", el), {
      changed: (s) => {
        tonight = s;
        paintNote();
      },
    });
  paintNote();
  let shown = "";
  const paintToday = () => {
    const queue = todaysQueue();
    const box = $("#cd-song", el);
    if (!box || !queue || shown === JSON.stringify(queue)) return;
    shown = JSON.stringify(queue);
    box.innerHTML = queueCard(queue, queue.length > 1 ? "songs for today" : "a song for today");
    remark();
  };
  paintToday();
  const wait = todo ? mountWait(el, !!back) : () => {};
  const off = onChange((w) => {
    if (w === "letters") paintMail();
    if (w === "profiles") again();
    if (w === "settings" || w === "profiles") paintNote();
    if (w === "settings" || w === "daily" || w === "song") paintToday();
    wait(w);
  });

  const units = Object.fromEntries($$("#cd [data-u]", el).map((e) => [e.dataset.u, e]));
  const pad = (n) => String(n).padStart(2, "0");
  const day = dayKey();
  const target = launchAt().getTime();
  let timer;
  // The two lights, only in the last hour. If anything goes wrong there, it stays dark.
  let closeDoor = null;
  const lights = (n) => {
    const box = $("#cd-door", el);
    if (!box) return;
    box.hidden = !n;
    box.innerHTML = `<i class="window lit"></i>`.repeat(n);
    box.setAttribute("aria-label", n === 2 ? "two lights at the door" : "a light at the door");
  };
  const checkDoor = () => {
    const on = door && doorHour();
    if (on === !!closeDoor) return;
    if (on) {
      closeDoor = () => {};
      try {
        closeDoor = openDoor(lights);
      } catch (e) {
        console.warn("door", e);
      }
    } else {
      closeDoor();
      closeDoor = null;
      lights(0);
    }
  };
  const stop = () => {
    clearInterval(timer);
    off();
    if (closeDoor) closeDoor();
    closeDoor = null;
  };
  const tick = () => {
    const u = until(launchAt(), serverNow());
    if (u.ms <= 0) {
      stop();
      return onOpen();
    }
    // A new day (new clue, new song), or the launch moved: draw it again.
    if (dayKey() !== day || launchAt().getTime() !== target) {
      stop();
      return onOpen("day");
    }
    checkDoor();
    units.d.textContent = u.d;
    units.h.textContent = pad(u.h);
    units.m.textContent = pad(u.m);
    units.s.textContent = pad(u.s);
    // The needle swings closer over the last ten days.
    const near = 1 - Math.min(u.ms / (10 * 864e5), 1);
    deck.style.setProperty("--arm", `${(-14 + near * 26).toFixed(2)}deg`);
    const ten = u.ms <= 10000;
    $("#cd", el).hidden = ten;
    $("#cd-ten", el).hidden = !ten;
    if (ten) {
      $("#cd-ten", el).textContent = Math.ceil(u.ms / 1000);
      $("#cd-title", el).textContent = "any second now";
      deck.classList.add("on");
    }
  };
  tick();
  timer = setInterval(tick, 250);
  return stop;
}

/* Small things to do before it opens: a star, a line, the songs of the first day, a drawing. Each row says
   what it does, and once it's done, what is waiting. Returns a function to call when shared data changes. */
function mountWait(el, previewing) {
  const songBtn = $("#w-song", el);
  const starBtn = $("#w-star", el);
  const opens = () => esc(fmtKey(dayKey(launchAt())));
  /** `done`: what is there already, in front of the line about what comes next. */
  const say = (id, html, done = "") => {
    const box = $(`#${id}-text`, el);
    if (box) box.innerHTML = (done ? `<span class="wait-done">${done}</span> ` : "") + html; // no box: the countdown is gone
  };
  const paintStar = () => {
    const mine = !previewing && S.stars.some((x) => x.by === S.p.nenaUid && x.day === dayKey() && x.count > 0);
    if (mine) say("w-star", "You can send another.", metToday() ? "Your stars met today." : "Yours is up there today.");
    else say("w-star", `It means “thinking of you”. One tap sends it, and ${maz()} sees it arrive.`);
  };

  let key = "";
  let opening = [];
  const paintSong = (songs = opening) => {
    opening = songs;
    // One of his is kept as its id: the name is looked up, and comes with "song".
    let [song, ...more] = songs;
    if (song && song.rec && !song.title) song = recSong(song.rec) || { title: "A song you picked" };
    if (song) say("w-song", "Tap to change.", `<bdi>${esc(song.title)}</bdi>${more.length ? ` and ${more.length} more` : ""} will be here on ${opens()}.`);
    else say("w-song", "Pick one or a few. They'll be here for both of you to play on the first day.");
  };
  const loadSong = async () => {
    const k = dayKey(launchAt());
    if (k === key) return;
    key = k;
    paintSong([]);
    if (previewing) return; // what she picked is a surprise for him
    try {
      const picked = await picksFor(k);
      if (k === key) paintSong(picked);
    } catch (e) {
      console.warn("opening song", e);
    }
  };
  // Once she has left one, the row says so, and when it opens.
  const paintLine = (days) => {
    const n = days.length;
    if (n) say("w-line", "Tap to change it or add another.", n > 1 ? `${n} are waiting for ${maz()}. The first opens on ${esc(fmtKey(days[0]))}.` : `Yours is waiting for ${maz()}. It opens on ${esc(fmtKey(days[0]))}.`);
    else say("w-line", `A few words of yours. They stay shut until ${opens()}, then ${maz()} can read them.`);
  };
  const loadLine = async () => {
    if (previewing) return;
    try {
      paintLine((await linesWaiting()).map((w) => w.day));
    } catch (e) {
      console.warn("her lines", e);
    }
  };
  const paintShapes = (list) => {
    const days = list.map((s) => s.day).filter((d) => d > dayKey()).sort();
    const n = days.length;
    if (n) say("w-sky", "Tap to change it or draw another.", n > 1 ? `${n} are waiting for ${maz()}. The next opens on ${esc(fmtKey(days[0]))}.` : `Yours is waiting for ${maz()}. It opens on ${esc(fmtKey(days[0]))}.`);
    else say("w-sky", `Use your finger, then choose a night. From that midnight, ${maz()} can watch it draw itself.`);
  };
  paintShapes([]);
  if (!previewing && $("#w-sky", el)) myShapes().then(paintShapes, (e) => console.warn("shapes", e));
  paintStar();
  paintLine([]);
  loadLine();
  loadSong();

  if (previewing) {
    // Maz is only looking: these are hers to do.
    for (const b of $$(".wait-row", el)) b.onclick = () => toast(`Only ${S.p.other} can do this one`);
  } else {
    songBtn.onclick = async () => {
      if (songBtn.ariaBusy) return;
      const day = dayKey(launchAt());
      songBtn.ariaBusy = "true";
      let picked;
      try {
        picked = await picksFor(day);
      } catch {
        return toast(navigator.onLine ? "That didn't work. Try again." : "No connection right now. Try again when you're back online.");
      } finally {
        songBtn.ariaBusy = null;
      }
      pickSongs({
        title: `Songs for ${fmtKey(day)}`,
        picked,
        draft: day,
        save: async (songs) => {
          const saved = await setSongs(day, songs);
          if (saved && day === key) paintSong(songs);
          toast(!saved ? "That didn't save. Try again when you're online." : !songs.length ? "That day gets its song by itself" : `Saved for ${fmtKey(day)}`);
          return saved;
        },
      });
    };
    starBtn.onclick = () => starSheet({ sky: false });
    $("#w-line", el).onclick = () => lineSheet(loadLine);
    if ($("#w-sky", el)) $("#w-sky", el).onclick = () => shapesSheet(paintShapes);
  }
  return (w) => {
    if (w === "stars") paintStar();
    if (w === "profiles") for (const x of [paintStar, loadLine]) x();
    if (w === "settings") loadSong();
    if (w === "song") paintSong();
  };
}

/** The midnight moment: a sealed envelope that opens into the mailbox. */
export function mountOpening(el, { onDone }) {
  const newYear = dayKey().slice(5) === "01-01";
  el.innerHTML = `
    <div class="center-stack opening">
      <p class="eyebrow">Side C · ${esc(dayKey(launchAt()).slice(0, 4))}</p>
      <h1 class="title">${newYear ? `Happy new year, ${S.p.htmlOf(S.p.nenaUid)}` : `It's open, ${S.p.htmlOf(S.p.nenaUid)}`}</h1>
      <p class="muted">A mailbox, for the two of us.</p>
      <div class="envelope envelope-lg">
        <svg class="flap" viewBox="0 0 300 200" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0 L150 124 L300 0" /></svg>
        <button class="seal-button" id="op-seal" aria-label="Break the seal and open the mailbox">${sealHtml("now", 84, "seal-big")}</button>
      </div>
      <p class="hand">break the seal</p>
    </div>`;
  // The whole envelope and the words open it too.
  for (const x of [$(".envelope", el), $(".hand", el)]) x.onclick = (e) => !e.target.closest("button") && $("#op-seal", el).click();
  $("#op-seal", el).onclick = (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    buzz(25);
    const calm = reduceMotion();
    $(".seal", b).classList.add(calm ? "fade-out" : "breaking");
    if (!calm) $(".opening", el).classList.add("leaving");
    setTimeout(onDone, calm ? 200 : 900);
  };
}

/* ---------------- Home Screen help (iPhone) ---------------- */

/* Real screenshots go in assets/install/step-1.png and step-2.png. Until they
   exist, these drawings are shown instead. */
const DRAWN = [
  `<svg viewBox="0 0 240 150" role="img" aria-label="Safari's bottom bar with the Share button circled">
    <rect class="i-screen" x="1" y="-30" width="238" height="179" rx="18" />
    <path class="i-line" d="M24 18 H150 M24 34 H200 M24 50 H176" />
    <rect class="i-bar" x="12" y="82" width="216" height="50" rx="25" />
    <path class="i-ink" d="M38 100 L30 107 L38 114" />
    <rect class="i-field" x="54" y="93" width="84" height="28" rx="14" />
    <g class="i-hot"><path d="M166 104 H160 V121 H180 V104 H174 M170 112 V94 M164 100 L170 94 L176 100" /></g>
    <circle class="i-ring" cx="170" cy="107" r="21" />
    <g class="i-dots"><circle cx="202" cy="107" r="2.2" /><circle cx="209" cy="107" r="2.2" /><circle cx="216" cy="107" r="2.2" /></g>
  </svg>`,
  `<svg viewBox="0 0 240 150" role="img" aria-label="The share list with Add to Home Screen circled">
    <rect class="i-screen" x="1" y="1" width="238" height="179" rx="18" />
    <rect class="i-bar" x="16" y="16" width="208" height="122" rx="12" />
    <path class="i-line" d="M32 36 H130 M16 56 H224 M16 98 H224 M32 118 H112" />
    <text class="i-text" x="32" y="82">Add to Home Screen</text>
    <rect class="i-ink" x="190" y="67" width="20" height="20" rx="5" /><path class="i-ink" d="M200 72 V82 M195 77 H205" />
    <rect class="i-ring" x="20" y="60" width="200" height="34" rx="9" />
  </svg>`,
];
const picture = (n) => `<div class="step-pic" data-step="${n}">${DRAWN[n - 1]}<img src="assets/install/step-${n}.png" alt="Screenshot of step ${n}" hidden /></div>`;

const stepsHtml = () => `
  <ol class="install-steps">
    <li><p>In Safari, tap <b>Share</b>. If you don't see it, tap <b>•••</b> first.</p>${picture(1)}</li>
    <li><p>Scroll down and tap <b>Add to Home Screen</b>. Leave <b>Open as Web App</b> on, then tap <b>Add</b>.</p>${picture(2)}</li>
  </ol>`;

function showPictures(el) {
  $$(".step-pic img", el).forEach((img) => {
    const use = () => {
      if (!img.naturalWidth) return;
      img.hidden = false;
      $("svg", img.parentElement).remove();
    };
    if (img.complete) use();
    else img.onload = use;
  });
}

/** The first thing an iPhone sees in the browser, before signing in. */
export function mountInstall(el, { onSkip }) {
  el.innerHTML = `
    <div class="center-stack install-page">
      <img class="install-icon" src="assets/icons/apple-touch-icon.png" alt="" width="72" height="72" />
      <h1 class="title">First, put it on your Home Screen</h1>
      <p class="muted">Then open it from the new icon. It stays signed in there${pushReady() ? ", and it can let you know when something arrives" : ""}.</p>
      ${insideOtherApp() ? `<p class="banner">You're inside another app right now. Open this page in <b>Safari</b> first.</p>` : ""}
      ${stepsHtml()}
      <button class="link" id="install-skip">not now, open it here</button>
    </div>`;
  showPictures(el);
  $("#install-skip", el).onclick = onSkip;
}

export function installSheet() {
  const s = openSheet(`<h3 class="sheet-title">Keep it on your Home Screen</h3>${stepsHtml()}<p class="muted">Then open it from the new icon and sign in once more.</p>`, { label: "Add to Home Screen" });
  showPictures(s.el);
}

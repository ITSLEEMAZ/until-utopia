/* =====================================================================
   UNTIL UTOPIA — Side B (her Feb 2027 birthday record) · behaviour
   This file is public and holds no personal text. The words live in
   Firestore (birthday/sideB) and only arrive once the record is open.
   load.js fetches them, fills window.SIDE_B, then calls startSideB().
   ===================================================================== */
window.startSideB = function startSideB(firstVisit) {
  "use strict";

  const {
    SONGS,
    CONFIG,
    FIRST_CHAT = [],
    STATS = [],
    ACHIEVEMENTS = [],
    DAY_NOTES = {},
    UNSENT = [],
    OPEN_WHEN = [],
    REASONS = [],
    LETTER = "",
    SKY = 0,
  } = window.SIDE_B;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const buzz = (ms = 12) => {
    if (!navigator.vibrate || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return;
    try {
      navigator.vibrate(ms);
    } catch {}
  };
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const song = (title) => SONGS.find((s) => s.title === title);

  const store = {
    get(k, fallback) {
      try {
        const v = localStorage.getItem("b2b-sideb:" + k);
        return v === null ? fallback : JSON.parse(v);
      } catch {
        return fallback;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem("b2b-sideb:" + k, JSON.stringify(v));
      } catch {}
    },
  };

  /* ---------------- confetti ---------------- */
  let heartShape = null;
  function party(opts = {}) {
    if (typeof confetti !== "function" || reduceMotion) return;
    if (!heartShape && confetti.shapeFromText) {
      heartShape = confetti.shapeFromText({ text: "♥", scalar: 2, color: "#ff3d9a" });
    }
    confetti({
      particleCount: 24,
      spread: 70,
      startVelocity: 32,
      origin: { y: 0.7 },
      colors: ["#ff3d9a", "#4aa8ff", "#ffffff"],
      shapes: heartShape ? [heartShape, "circle"] : ["circle"],
      scalar: heartShape ? 1.4 : 1,
      ...opts,
    });
  }
  function cannons(ms = 2500) {
    if (typeof confetti !== "function" || reduceMotion) return;
    const end = Date.now() + ms;
    (function frame() {
      party({ particleCount: 3, angle: 60, spread: 55, origin: { x: 0, y: 0.8 } });
      party({ particleCount: 3, angle: 120, spread: 55, origin: { x: 1, y: 0.8 } });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
  }

  /* ---------------- toast ---------------- */
  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  /* ---------------- starfield ---------------- */
  function starfield() {
    const c = $("#stars");
    const ctx = c.getContext("2d");
    let w, h, stars;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    function resize() {
      w = c.width = innerWidth * dpr;
      h = c.height = innerHeight * dpr;
      const count = Math.round((innerWidth * innerHeight) / 9000);
      stars = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: (Math.random() * 1.1 + 0.3) * dpr,
        p: Math.random() * Math.PI * 2,
        s: Math.random() * 0.02 + 0.005,
        blue: Math.random() < 0.18,
      }));
      draw(0);
    }
    function draw(t) {
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        ctx.globalAlpha = reduceMotion ? 0.6 : 0.35 + 0.65 * Math.abs(Math.sin(s.p + t * s.s * 0.06));
        ctx.fillStyle = s.blue ? "#9fd0ff" : "#ffe6f3";
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    let last = 0;
    function loop(t) {
      if (t - last > 50) {
        draw(t);
        last = t;
      }
      requestAnimationFrame(loop);
    }
    let rT;
    addEventListener("resize", () => {
      clearTimeout(rT);
      rT = setTimeout(resize, 150);
    });
    resize();
    if (!reduceMotion) requestAnimationFrame(loop);
  }

  /* ---------------- Spotify mini player ---------------- */
  const player = (() => {
    const box = $("#player");
    const label = $("#player-label");
    const mount = $("#player-embed");
    let apiPromise = null;
    let controller = null;
    function loadApi() {
      if (apiPromise) return apiPromise;
      apiPromise = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("spotify api timeout")), 8000);
        window.onSpotifyIframeApiReady = (api) => {
          clearTimeout(timeout);
          resolve(api);
        };
        const s = document.createElement("script");
        s.src = "https://open.spotify.com/embed/iframe-api/v1";
        s.async = true;
        s.onerror = () => reject(new Error("spotify api failed"));
        document.head.appendChild(s);
      });
      return apiPromise;
    }
    function plainEmbed(s) {
      mount.innerHTML = `<iframe title="${esc(s.title)} on Spotify" src="https://open.spotify.com/embed/track/${s.id}?utm_source=generator&theme=0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>`;
    }
    function markPlaying(s) {
      $$(".song.playing").forEach((e) => e.classList.remove("playing"));
      if (s) $$(`.song[data-n="${s.n}"]`).forEach((e) => e.classList.add("playing"));
    }
    async function play(s) {
      if (!s) return;
      box.hidden = false;
      label.textContent = `now playing · ${s.title} — ${s.artist}`;
      markPlaying(s);
      const uri = "spotify:track:" + s.id;
      try {
        const api = await loadApi();
        if (!controller) {
          const holder = document.createElement("div");
          mount.innerHTML = "";
          mount.appendChild(holder);
          await new Promise((resolve) => {
            api.createController(holder, { uri, width: "100%", height: 80 }, (c) => {
              controller = c;
              c.addListener("ready", () => c.play());
              c.addListener("playback_update", (e) => $("#vinyl").classList.toggle("spinning", !e.data.isPaused));
              resolve();
            });
          });
        } else {
          controller.loadUri(uri);
          controller.play();
        }
      } catch {
        controller = null;
        plainEmbed(s);
      }
    }
    function close() {
      if (controller) controller.pause();
      box.hidden = true;
      markPlaying(null);
      $("#vinyl").classList.remove("spinning");
    }
    $("#player-close").addEventListener("click", close);
    return { play, close };
  })();

  const bySong = (n) => SONGS.find((s) => s.n === n);

  /* ---------------- dates ---------------- */
  const parseDay = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const fmtDay = (iso, approx) => {
    const s = parseDay(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    return approx ? "around " + s : s;
  };
  const dayOfYear = (d) => Math.round((d - new Date(d.getFullYear(), 0, 1)) / 864e5);

  const DAYS = [];
  for (const s of SONGS) {
    let g = DAYS[DAYS.length - 1];
    if (!g || g.date !== s.date) DAYS.push((g = { date: s.date, approx: s.approx, songs: [] }));
    g.songs.push(s);
  }
  const TWICE = SONGS.filter((s) => SONGS.some((o) => o.id === s.id && o.by !== s.by));

  /* ---------------- 01 · origin ---------------- */
  function firstChat() {
    const box = $("#first-chat");
    let i = 0;
    const next = () => {
      if (i >= FIRST_CHAT.length) return;
      const msg = FIRST_CHAT[i++];
      const typing = document.createElement("div");
      typing.className = "typing-dots";
      typing.innerHTML = "<i></i><i></i><i></i>";
      if (msg.by === "M") typing.style.alignSelf = "flex-end";
      box.appendChild(typing);
      setTimeout(
        () => {
          typing.remove();
          const b = document.createElement("div");
          b.className = "bubble bubble--" + msg.by.toLowerCase();
          b.textContent = msg.text;
          box.appendChild(b);
          if (i === FIRST_CHAT.length) setTimeout(() => party({ particleCount: 16 }), 250);
          setTimeout(next, 700);
        },
        reduceMotion ? 0 : 1100,
      );
    };
    next();
  }

  function timer() {
    const start = parseDay(CONFIG.startDate || "2019-01-01");
    const u = Object.fromEntries($$("#timer [data-u]").map((e) => [e.dataset.u, e]));
    const tick = () => {
      const now = new Date();
      let years = now.getFullYear() - start.getFullYear();
      let anniv = new Date(start);
      anniv.setFullYear(start.getFullYear() + years);
      if (anniv > now) {
        years--;
        anniv = new Date(start);
        anniv.setFullYear(start.getFullYear() + years);
      }
      const diff = now - anniv;
      u.y.textContent = years;
      u.d.textContent = Math.floor(diff / 864e5);
      u.h.textContent = Math.floor(diff / 36e5) % 24;
      u.m.textContent = Math.floor(diff / 6e4) % 60;
      u.s.textContent = Math.floor(diff / 1e3) % 60;
    };
    tick();
    setInterval(tick, 1000);
  }

  /* ---------------- 02 · character sheet ---------------- */
  function sheet() {
    $("#level").textContent = CONFIG.age ?? "??";
    $("#stats").innerHTML = STATS.map(
      (s, i) => `
      <span>${esc(s.name)}</span>
      <div class="bar"><i data-i="${i}"></i></div>
      <span class="stat-val" data-i="${i}">${s.value ?? "NEW"}</span>`,
    ).join("");
    $("#achievements").innerHTML = ACHIEVEMENTS.map(
      (a) => `<li><span class="ach-icon">${esc(a.icon)}</span><div><b>${esc(a.title)}</b><small>${esc(a.text)}</small></div></li>`,
    ).join("");
    let taps = 0;
    let tapTimer;
    $("#avatar").addEventListener("click", () => {
      buzz(8);
      taps++;
      clearTimeout(tapTimer);
      tapTimer = setTimeout(() => (taps = 0), 1500);
      if (taps >= 5) {
        taps = 0;
        toast("no grandma lol 👵");
        party({ particleCount: 40, origin: { y: 0.4 } });
        buzz([20, 40, 20]);
      }
    });
  }

  function levelUpStats() {
    STATS.forEach((s, i) => {
      const bar = $(`.bar i[data-i="${i}"]`);
      const val = $(`.stat-val[data-i="${i}"]`);
      bar.style.width = Math.min(s.value ?? 40, 100) + "%";
      setTimeout(() => {
        bar.style.width = Math.min(s.levelUp, 100) + "%";
        const from = s.value ?? 0;
        const to = s.levelUp;
        const t0 = performance.now();
        const dur = reduceMotion ? 1 : 1200;
        const step = (t) => {
          const k = Math.min((t - t0) / dur, 1);
          const v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
          val.textContent = v;
          val.classList.toggle("over", v > 100);
          if (k < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }, 1300 + i * 250);
    });
  }

  /* ---------------- 03 · year chart ---------------- */
  function yearChart() {
    const W = 340,
      H = 214,
      AX = 112,
      X0 = 10,
      XW = 320;
    const x = (iso) => X0 + (dayOfYear(parseDay(iso)) / 365) * XW;
    const months = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
    let dots = "";
    let k = 0;
    for (const day of DAYS) {
      let up = 0,
        down = 0;
      for (const s of day.songs) {
        const cy = s.by === "M" ? AX - 8 - up++ * 6 : AX + 8 + down++ * 6;
        const color = s.by === "M" ? "#4aa8ff" : "#ff3d9a";
        dots += `<circle cx="${x(day.date).toFixed(1)}" cy="${cy}" r="2.4" fill="${color}" style="opacity:0;transition-delay:${k++ * 22}ms"><title>${esc(s.title)} · ${esc(fmtDay(day.date, day.approx))}</title></circle>`;
      }
    }
    const monthLabels = months
      .map((m, i) => `<text class="month" x="${(X0 + (i / 12) * XW + XW / 24).toFixed(1)}" y="${H - 2}" text-anchor="middle">${m}</text>`)
      .join("");
    $("#year-chart").innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
        <line x1="${X0}" x2="${X0 + XW}" y1="${AX}" y2="${AX}" stroke="rgba(255,255,255,.16)" stroke-width="1"/>
        <text class="note" x="${x("2026-06-19")}" y="${AX - 10}" text-anchor="middle">the quiet months</text>
        <text class="note" x="${x("2026-06-19")}" y="${AX + 20}" text-anchor="middle">(we were busy)</text>
        <text class="note" x="${x("2026-01-12")}" y="34">day one</text>
        <text class="note" x="${x("2026-11-05")}" y="22" text-anchor="end">all at once →</text>
        ${dots}
        ${monthLabels}
      </svg>`;
    $("#year-chart").setAttribute(
      "aria-label",
      `Dots for every song added in 2026: a burst on January 2nd, a few scattered through the year, and a big burst in November and December.`,
    );
    const hers = SONGS.filter((s) => s.by === "N").length;
    const both = DAYS.filter((d) => new Set(d.songs.map((s) => s.by)).size === 2).length;
    let gap = 0;
    for (let i = 1; i < DAYS.length; i++) {
      gap = Math.max(gap, Math.round((parseDay(DAYS[i].date) - parseDay(DAYS[i - 1].date)) / 864e5));
    }
    $("#facts").innerHTML = [
      [SONGS.length, "songs between us"],
      [`${hers} / ${SONGS.length - hers}`, "yours / mine"],
      [both, "days we both added songs"],
      [gap, "days of our longest silence — and we still came back"],
    ]
      .map(([b, s]) => `<div class="fact"><b>${b}</b><small>${s}</small></div>`)
      .join("");
  }
  function revealChart() {
    $$("#year-chart circle").forEach((c) => (c.style.opacity = 1));
  }

  /* ---------------- 04 · the thread ---------------- */
  function songButton(s) {
    const twice = TWICE.some((t) => t.n === s.n);
    return `
      <button class="song song--${s.by.toLowerCase()}" data-n="${s.n}" aria-label="Play ${esc(s.title)} by ${esc(s.artist)}, added by ${s.by === "N" ? "you" : "me"}">
        <img src="${s.cover}" alt="" loading="lazy" width="44" height="44" />
        <span class="song-meta">
          <span class="song-title">${esc(s.title)}</span>
          <span class="song-artist">${esc(s.artist)}</span>
          ${twice ? `<span class="song-badge">✦ we both added this</span>` : ""}
        </span>
      </button>`;
  }
  function thread() {
    const el = $("#thread");
    el.innerHTML =
      `<p class="day-note" style="margin-top:14px">pink is you · blue is me</p>` +
      DAYS.map(
        (d) => `
        <div class="day">${esc(fmtDay(d.date, d.approx))}</div>
        ${DAY_NOTES[d.date] ? `<p class="day-note">${esc(DAY_NOTES[d.date])}</p>` : ""}
        ${d.songs.map(songButton).join("")}`,
      ).join("");
    $("#jump-latest").addEventListener("click", () => {
      el.scrollTo({ top: el.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
    });
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-play]") || e.target.closest(".song");
    if (!b) return;
    buzz(8);
    player.play(bySong(+(b.dataset.play || b.dataset.n)));
  });

  /* ---------------- 05 · where we meet ---------------- */
  function meet() {
    const mine = TWICE.find((s) => s.by === "M");
    const yours = TWICE.find((s) => s.by === "N");
    if (mine && yours) {
      $("#twice").innerHTML = `
        <p class="eyebrow">the song we both chose</p>
        <div class="twice-covers">
          <img src="${mine.cover}" alt="" width="92" height="92" loading="lazy" />
          <span>=</span>
          <img src="${yours.cover}" alt="" width="92" height="92" loading="lazy" />
        </div>
        <h3>${esc(mine.title)}</h3>
        <p>I added it on ${esc(fmtDay(mine.date))}. You added it again ${esc(fmtDay(yours.date, yours.approx))}.
        Neither of us noticed. Same song, same playlist, twice.</p>
        <button class="pill" data-play="${mine.n}">▶ play it</button>`;
    } else {
      $("#twice").hidden = true;
    }
    const twiceIds = new Set(TWICE.map((s) => s.id));
    const names = (s) =>
      s.artist
        .replace(/ & The Scene$/, "")
        .split(/,\s*/)
        .map((a) => a.trim());
    const set = (by) => new Set(SONGS.filter((s) => s.by === by && !twiceIds.has(s.id)).flatMap(names));
    const n = set("N"),
      m = set("M");
    const shared = [...n].filter((a) => m.has(a));
    const words = ["Zero", "One", "Two", "Three", "Four", "Five", "Six"];
    $("#venn").innerHTML = `
      <p class="eyebrow">artists we both reached for</p>
      <div class="venn-wrap">
        <div class="venn-c venn-c--n"></div>
        <div class="venn-c venn-c--m"></div>
        <span class="venn-label venn-label--n">you<br><small>${n.size - shared.length}</small></span>
        <span class="venn-label venn-label--m">me<br><small>${m.size - shared.length}</small></span>
        <div class="venn-mid">${shared.map(esc).join("<br>")}</div>
      </div>
      <p>${words[shared.length] || shared.length} artist${shared.length === 1 ? "" : "s"} we each found on our own. Different taste, same heart.</p>`;
  }

  /* ---------------- 06 · unsent ---------------- */
  function unsent() {
    const sent = new Set(store.get("sent", []));
    const el = $("#drafts");
    el.innerHTML = UNSENT.map(
      (d, i) => `
      <div class="draft${sent.has(i) ? " sent" : ""}" data-i="${i}">
        <button class="draft-bubble">${esc(d.text)}${d.song ? " ♫" : ""}</button>
        <span class="draft-status">${sent.has(i) ? "Delivered · a little late ✓✓" : "Draft · " + esc(d.when)}</span>
      </div>`,
    ).join("");
    el.addEventListener("click", (e) => {
      const row = e.target.closest(".draft");
      if (!row) return;
      const i = +row.dataset.i;
      const d = UNSENT[i];
      if (d.song) player.play(song(d.song));
      if (row.classList.contains("sent")) return;
      row.classList.add("sent");
      $(".draft-status", row).textContent = "Delivered · a little late ✓✓";
      buzz(15);
      sent.add(i);
      store.set("sent", [...sent]);
      if (sent.size === UNSENT.length) {
        toast("all delivered 🤍");
        party();
      }
    });
  }

  /* ---------------- 07 · open when ---------------- */
  function openWhen() {
    const opened = new Set(store.get("opened", []));
    const grid = $("#envelopes");
    grid.innerHTML = OPEN_WHEN.map(
      (o, i) => `
      <button class="envelope${opened.has(i) ? " opened" : ""}" data-i="${i}">
        <small>open when</small><b>${esc(o.when)}</b>
      </button>`,
    ).join("");
    grid.addEventListener("click", (e) => {
      const env = e.target.closest(".envelope");
      if (!env) return;
      const i = +env.dataset.i;
      const o = OPEN_WHEN[i];
      const s = song(o.song);
      $("#ow-title").textContent = "…" + o.when;
      $("#ow-text").textContent = o.text;
      const chip = $("#ow-song");
      if (s) {
        chip.hidden = false;
        chip.dataset.play = s.n;
        chip.innerHTML = `<img src="${s.cover}" alt="" width="44" height="44" /><span><b>${esc(s.title)}</b><small>${esc(s.artist)} · added by ${s.by === "N" ? "you" : "me"}</small></span><span class="play" aria-hidden="true">▶</span>`;
        chip.setAttribute("aria-label", `Play ${s.title}`);
      } else chip.hidden = true;
      openModal("#ow-modal");
      env.classList.add("opened");
      opened.add(i);
      store.set("opened", [...opened]);
    });
  }

  /* ---------------- modals ---------------- */
  let lastFocus = null;
  function openModal(sel) {
    lastFocus = document.activeElement;
    const m = $(sel);
    m.hidden = false;
    document.body.style.overflow = "hidden";
    $(".close", m).focus({ preventScroll: true });
  }
  function closeModal(m) {
    m.hidden = true;
    document.body.style.overflow = "";
    if (m.id === "letter-modal") letter.pause();
    if (lastFocus) lastFocus.focus({ preventScroll: true });
  }
  $$(".sheet-modal").forEach((m) => {
    m.addEventListener("click", (e) => {
      if (e.target === m || e.target.closest("[data-close]")) closeModal(m);
    });
  });
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const open = $$(".sheet-modal").find((m) => !m.hidden);
    if (open) closeModal(open);
  });

  /* ---------------- 08 · reprise ---------------- */
  function reprise() {
    let i = 0;
    const box = $("#box");
    const out = $("#reason");
    const count = $("#reason-count");
    box.addEventListener("click", () => {
      if (!REASONS.length) return;
      out.textContent = REASONS[i];
      out.classList.remove("pop");
      void out.offsetWidth;
      out.classList.add("pop");
      box.classList.remove("shake");
      void box.offsetWidth;
      box.classList.add("shake");
      count.textContent = `${i + 1} of ${REASONS.length}${i + 1 === REASONS.length ? " · and counting" : ""}`;
      i = (i + 1) % REASONS.length;
      buzz(10);
      const r = box.getBoundingClientRect();
      party({ particleCount: 14, origin: { x: (r.left + r.width / 2) / innerWidth, y: r.top / innerHeight } });
    });
  }

  /* ---------------- 10 · letter (typewriter) ---------------- */
  const letter = (() => {
    const out = $("#letter-text");
    const skip = $("#letter-skip");
    let pos = 0;
    let timerId = null;
    let done = false;
    function finish() {
      clearTimeout(timerId);
      pos = LETTER.length;
      out.textContent = LETTER;
      out.classList.remove("typing");
      skip.hidden = true;
      if (!done) {
        done = true;
        unlockHidden(true);
      }
    }
    function type() {
      if (pos >= LETTER.length) return finish();
      pos = Math.min(pos + 2, LETTER.length);
      out.textContent = LETTER.slice(0, pos);
      const ch = LETTER[pos - 1];
      timerId = setTimeout(type, ch === "\n" ? 220 : ch === "." || ch === "," ? 140 : 32);
    }
    function open() {
      openModal("#letter-modal");
      if (done || reduceMotion) return finish();
      out.classList.add("typing");
      skip.hidden = false;
      type();
    }
    skip.addEventListener("click", finish);
    return { open, pause: () => clearTimeout(timerId) };
  })();
  $("#open-letter").addEventListener("click", () => {
    buzz(15);
    party({ particleCount: 30 });
    letter.open();
  });

  /* ---------------- 11 · hidden track ---------------- */
  function unlockHidden(announce) {
    const already = store.get("hidden", false);
    $("#t11").hidden = false;
    $("#hidden-track-li").hidden = false;
    store.set("hidden", true);
    universe();
    if (announce && !already) {
      setTimeout(() => {
        toast("a hidden track unlocked ✦");
        cannons(2500);
      }, 600);
    }
  }
  let universeStarted = false;
  function universe() {
    if (universeStarted) return;
    universeStarted = true;
    const c = $("#universe-canvas");
    const ctx = c.getContext("2d");
    const label = $("#universe-count");
    const dpr = Math.min(devicePixelRatio || 1, 2);
    let w, h;
    const stars = [];
    const bursts = [];
    let count = 0;
    function size() {
      const r = c.getBoundingClientRect();
      w = c.width = r.width * dpr;
      h = c.height = r.height * dpr;
    }
    size();
    addEventListener("resize", size);
    for (let i = 0; i < 40; i++) stars.push({ x: Math.random(), y: Math.random(), r: Math.random() * 1.2 + 0.4, p: Math.random() * 6, mine: false });
    // Their real sky, in rose.
    for (let i = 0; i < Math.min(SKY, 220); i++) stars.push({ x: Math.random(), y: Math.random() * 0.86, r: Math.random() * 0.9 + 1.2, p: Math.random() * 6, mine: false, ours: true });
    if (SKY) label.textContent = SKY === 1 ? "our first star is up here" : `all ${SKY} of our stars are up here`;
    c.addEventListener("pointerdown", (e) => {
      const r = c.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      stars.push({ x, y, r: 2.6, p: 0, mine: true });
      bursts.push({ x, y, t: 0 });
      count++;
      buzz(8);
      label.textContent =
        count === 1 ? "1 universe — I choose you" : count < 12 ? `${count} universes — I choose you in every one` : `${count} universes. Still you. Always you.`;
    });
    function frame(t) {
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        ctx.globalAlpha = reduceMotion ? 0.8 : 0.45 + 0.55 * Math.abs(Math.sin(s.p + t / 900));
        ctx.fillStyle = s.mine ? "#ff8cc6" : s.ours ? "#ee9a8e" : "#cfe6ff";
        if (s.mine) {
          ctx.shadowColor = "#ff3d9a";
          ctx.shadowBlur = 12 * dpr;
        }
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r * dpr, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      const mine = stars.filter((s) => s.mine);
      if (mine.length > 1) {
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = "#ff8cc6";
        ctx.lineWidth = 1 * dpr;
        ctx.beginPath();
        mine.forEach((s, i) => (i ? ctx.lineTo(s.x * w, s.y * h) : ctx.moveTo(s.x * w, s.y * h)));
        ctx.stroke();
      }
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.t += 1;
        ctx.globalAlpha = Math.max(0, 1 - b.t / 40);
        ctx.strokeStyle = "#4aa8ff";
        ctx.lineWidth = 1.5 * dpr;
        ctx.beginPath();
        ctx.arc(b.x * w, b.y * h, b.t * 1.4 * dpr, 0, Math.PI * 2);
        ctx.stroke();
        if (b.t > 40) bursts.splice(i, 1);
      }
      ctx.globalAlpha = 1;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ---------------- scroll-triggered bits ---------------- */
  function observe() {
    const once = { t1: firstChat, t2: levelUpStats, t3: revealChart };
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          en.target.classList.add("in");
          const fn = once[en.target.id];
          if (fn) {
            delete once[en.target.id];
            fn();
          }
          if (!en.target.id) io.unobserve(en.target);
        }
      },
      { threshold: 0.25 },
    );
    $$(".track > *").forEach((el) => {
      el.classList.add("reveal");
      io.observe(el);
    });
    Object.keys(once).forEach((id) => io.observe($("#" + id)));
  }

  /* ---------------- start ---------------- */
  $(".end .hand").textContent = "— " + (CONFIG.from || "Maz");
  starfield();
  timer();
  sheet();
  yearChart();
  thread();
  meet();
  unsent();
  openWhen();
  reprise();
  if (store.get("hidden", false)) unlockHidden(false);
  observe();
  $("#vinyl").addEventListener("click", () => {
    buzz(10);
    const v = $("#vinyl");
    v.classList.toggle("spinning");
    if (v.classList.contains("spinning")) party({ particleCount: 18, origin: { y: 0.35 } });
  });
  if (firstVisit) {
    cannons(4000);
    setTimeout(() => toast("happy birthday 🤍"), 400);
  }
};

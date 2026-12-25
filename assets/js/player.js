/* The one shared mini-player, fixed above the tab bar.
   Playlist songs: Spotify's embed. Not logged in → it plays Spotify's own 30-second preview.
   Recordings: one <audio> element. Starting one kind stops the other.
   play(song), or play([songs], i): from there on, one after the other, and it stops after the last. */
import { $, $$, esc } from "./ui.js";
import { onChange } from "./state.js";
import { recAudio, recClip, fmtTime } from "./recordings.js";
import { paintPlayerWhy } from "./whys.js";

let apiPromise = null;
let controller = null;
let current = null;
let queue = []; // what's being played, and where in it we are
let at = 0;
const next = () => queue[at + 1] || null;
const previous = () => queue[at - 1] || null;
let turn = 0; // which play() is the latest

/** Two parts of one recording are different songs on screen. */
export const songKey = (s) => (s.rec ? `rec-${s.rec}-${s.start || 0}-${s.end || ""}` : s.id);

/* ---------------- Spotify ---------------- */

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
    s.onerror = () => {
      clearTimeout(timeout);
      reject(new Error("spotify api failed"));
    };
    document.head.appendChild(s);
  });
  apiPromise.catch(() => {});
  return apiPromise;
}

function plainEmbed(song) {
  $("#player-embed").innerHTML = `<iframe title="${esc(song.title)} on Spotify" src="https://open.spotify.com/embed/track/${encodeURIComponent(
    song.id,
  )}?utm_source=generator" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>`;
}

/* The end of a song, as far as the embed tells: at the end, or back at 0 after getting there. */
let furthest = 0;
let since = 0; // when this one was asked for
let alone = false; // did the queue move on without a tap this time?
let goesAlone = false; // has that worked here before?
let waiting;
function onSpotify({ data } = {}) {
  if (!data || !data.duration) return;
  const { position, duration, isPaused } = data;
  // It was still starting when something else took over.
  if (!current || current.rec) return void (!isPaused && controller && controller.pause());
  // The last words of the song before this one.
  if (performance.now() - since < 1500 && position >= duration - 1500) return;
  if (!isPaused && position > 0) {
    clearTimeout(waiting);
    if (alone) goesAlone = true;
  }
  const wasNearEnd = furthest >= duration - 1500;
  if (position > furthest) furthest = position;
  if (position >= duration || (wasNearEnd && isPaused && (position === 0 || position >= duration - 500))) {
    furthest = 0;
    ended();
  }
}

/* The embed doesn't say when a song isn't available. Where the queue is known to go on by itself,
   silence means this one won't play. Elsewhere (iPhone) it may be waiting for a tap: then so do we. */
function expectSound(my) {
  clearTimeout(waiting);
  if (alone && goesAlone && next()) waiting = setTimeout(() => my === turn && navigator.onLine && ended(), 12000);
}

async function playSpotify(song, my) {
  stopAudio();
  // This tap has to count for the recordings further on, too.
  if (queue.slice(at + 1).some((s) => s.rec)) unlock();
  since = performance.now();
  $("#player-embed").hidden = false;
  $("#player-rec").hidden = true;
  furthest = 0;
  const uri = "spotify:track:" + song.id;
  try {
    const api = await loadApi();
    if (my !== turn) return;
    if (!controller) {
      const mount = $("#player-embed");
      const holder = document.createElement("div");
      mount.innerHTML = "";
      mount.appendChild(holder);
      await new Promise((resolve) => {
        api.createController(holder, { uri, width: "100%", height: 80 }, (c) => {
          controller = c;
          c.addListener("ready", () => current && !current.rec && c.play());
          c.addListener("playback_update", onSpotify);
          resolve();
        });
      });
    } else {
      controller.loadUri(uri);
      controller.play();
    }
    if (my === turn) expectSound(my);
  } catch {
    if (my !== turn) return;
    controller = null;
    plainEmbed(song);
  }
}

function stopSpotify() {
  $("#player-embed").hidden = true;
  if (controller) {
    try {
      controller.pause();
    } catch {}
  } else $("#player-embed").innerHTML = "";
}

/* ---------------- recordings ---------------- */

const audio = new Audio();
audio.preload = "auto";
audio.setAttribute("playsinline", "");

/* iPhone: an audio element may only start by itself once it has started inside a tap.
   The real sound arrives later, so a moment of silence goes first. */
let unlocked = false;
let silence = "";
function unlock() {
  if (unlocked || !audio.paused) return;
  if (!silence) {
    const b = new Uint8Array(44 + 400);
    const v = new DataView(b.buffer);
    const s = (o, t) => [...t].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
    s(0, "RIFF"), v.setUint32(4, b.length - 8, true), s(8, "WAVEfmt "), v.setUint32(16, 16, true), v.setUint16(20, 1, true), v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true), v.setUint32(28, 8000, true), v.setUint16(32, 1, true), v.setUint16(34, 8, true), s(36, "data"), v.setUint32(40, 400, true);
    b.fill(128, 44);
    silence = URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
  }
  audio.src = silence;
  audio.play().then(() => (unlocked = true), () => {});
}

const once = (el, name, ms) =>
  new Promise((ok) => {
    const end = () => {
      clearTimeout(t);
      el.removeEventListener(name, end);
      ok();
    };
    const t = setTimeout(end, ms);
    el.addEventListener(name, end);
  });

/** Plays `el` from `from` to `to`, and stops there. Returns a function that ends the watching. */
export function playRange(el, from, to, { tick = () => {}, end = () => {} } = {}) {
  let timer;
  const off = () => {
    clearTimeout(timer);
    el.removeEventListener("ended", over);
    el.removeEventListener("play", look);
  };
  const over = () => {
    off();
    el.pause();
    end();
  };
  const look = () => {
    clearTimeout(timer);
    const left = to - el.currentTime;
    tick(Math.min(el.currentTime, to));
    if (left <= 0.012) return over();
    if (!el.paused) timer = setTimeout(look, Math.min(left * 1000, 200));
  };
  el.addEventListener("ended", over);
  el.addEventListener("play", look);
  if (!el.paused) look();
  return off;
}

/** Puts a loaded file at a moment in it. */
export async function cue(el, url, from) {
  if (el.src !== url) {
    el.src = url;
    const ready = once(el, "loadedmetadata", 5000);
    el.load();
    await ready;
  }
  if (Math.abs(el.currentTime - from) > 0.005) {
    const there = once(el, "seeked", 3000);
    el.currentTime = from;
    await there;
  }
}

let range = null; // { from, to } of what's in the element now, null while loading
let unwatch = () => {};
let state = "";

function paintRec(s, part = 0) {
  state = s;
  const b = $("#pr-play");
  b.classList.toggle("busy", s === "loading");
  b.textContent = s === "playing" ? "❚❚" : s === "loading" ? "" : "▶";
  b.setAttribute("aria-label", s === "playing" ? "Pause" : s === "loading" ? "Loading" : "Play");
  const note = $("#pr-note");
  note.textContent =
    s === "loading" ? (part > 0 && part < 1 ? `loading ${Math.round(part * 100)}%` : "loading…") : s === "tap" ? "tap play to start" : s === "failed" ? (navigator.onLine ? (next() ? "Couldn't play this one. The next one is coming." : "Couldn't play this one. Tap to try again.") : "No connection right now. Tap to try again.") : "";
  note.hidden = !note.textContent;
  $("#pr-line").hidden = !note.hidden;
}
function paintTime(t) {
  if (!range) return;
  const seek = $("#pr-seek");
  const at = Math.max(0, t - range.from);
  const all = range.to - range.from;
  if (document.activeElement !== seek || !seek.matches(":active")) seek.value = Math.round((at / all) * 1000);
  seek.style.setProperty("--at", `${(at / all) * 100}%`);
  seek.setAttribute("aria-valuetext", `${fmtTime(at)} of ${fmtTime(all)}`);
  $("#pr-time").textContent = `${fmtTime(at)} / ${fmtTime(all)}`;
}

/* One that can't be played doesn't end the queue. */
function failed() {
  paintRec("failed");
  const my = turn;
  if (next() && navigator.onLine) setTimeout(() => my === turn && state === "failed" && ended(), 2500);
}

function watch() {
  unwatch();
  unwatch = playRange(audio, range.from, range.to, {
    tick: paintTime,
    end: () => {
      paintRec("paused");
      paintTime(range.from);
      ended();
    },
  });
}

async function start() {
  if (!range) return;
  try {
    if (audio.currentTime < range.from - 0.05 || audio.currentTime >= range.to - 0.05) audio.currentTime = range.from;
    watch();
    await audio.play();
    unlocked = true;
  } catch (e) {
    if (e.name === "AbortError") return;
    if (e.name === "NotAllowedError") paintRec("tap");
    else failed();
  }
}

async function playRec(song, my) {
  stopSpotify();
  $("#player-rec").hidden = false;
  unwatch();
  range = null;
  audio.pause();
  unlock();
  $("#pr-cover").innerHTML = song.cover ? `<img src="${esc(song.cover)}" alt="" width="48" height="48" />` : `<span class="cover-blank" aria-hidden="true">♪</span>`;
  paintRec("loading");
  setSession(song);
  try {
    const clip = await recClip(song.rec, song.start, song.end, (p) => my === turn && paintRec("loading", p));
    if (my !== turn) return;
    await cue(audio, clip.url, clip.from);
    if (my !== turn) return;
    if (audio.error) throw audio.error;
    range = { from: clip.from, to: clip.to };
    paintTime(clip.from);
    await start();
  } catch (e) {
    if (my !== turn) return;
    console.warn("song", e);
    failed();
  }
}

function stopAudio() {
  unwatch();
  range = null;
  audio.pause();
  setSession(null);
}

function setSession(song) {
  const ms = navigator.mediaSession;
  if (!ms) return;
  const set = (a, fn) => {
    try {
      ms.setActionHandler(a, fn);
    } catch {}
  };
  if (!song) {
    ms.metadata = null;
    for (const a of ["play", "pause", "nexttrack", "previoustrack", "seekto", "seekbackward", "seekforward"]) set(a, null);
    return;
  }
  ms.metadata = new MediaMetadata({ title: song.title, artist: song.artist || "", artwork: song.cover ? [{ src: song.cover, ...(song.cover.startsWith("data:") ? { sizes: "480x480", type: "image/jpeg" } : {}) }] : [] });
  set("play", () => start());
  set("pause", () => audio.pause());
  set("nexttrack", next() ? goNext : null);
  set("previoustrack", previous() ? goBack : null);
  set("seekto", (d) => range && (audio.currentTime = Math.min(range.from + d.seekTime, range.to - 0.1)));
}

/* ---------------- shared ---------------- */

function mark(song) {
  $$("[data-song-id].playing").forEach((e) => e.classList.remove("playing"));
  if (song) $$(`[data-song-id="${CSS.escape(songKey(song))}"]`).forEach((e) => e.classList.add("playing"));
}

const goNext = () => next() && play(queue, at + 1);
const goBack = () => previous() && play(queue, at - 1);
/* A song is over. A phone may refuse to go on by itself: "next" stays one tap away. */
const ended = () => next() && play(queue, at + 1, true);

function paintQueue() {
  const n = next();
  const had = document.activeElement;
  $("#player-queue").hidden = queue.length < 2;
  $("#player-prev").disabled = !previous();
  $("#player-prev").setAttribute("aria-label", previous() ? `Previous: ${previous().title}` : "Previous");
  $("#player-at").textContent = `${at + 1} of ${queue.length}`;
  const b = $("#player-next");
  b.hidden = !n;
  b.innerHTML = n ? `next · <b><bdi>${esc(n.title)}</bdi></b> <span aria-hidden="true">▸</span>` : "";
  if (had === b && b.hidden) $("#player-prev").focus();
  if (had === $("#player-prev") && had.disabled && !b.hidden) b.focus();
}

/** Call it straight from the tap. `byItself`: the one before it ended. */
export async function play(songs, i = 0, byItself = false) {
  const list = [songs].flat();
  const song = list[i];
  if (!song || !(song.id || song.rec)) return;
  const my = ++turn;
  clearTimeout(waiting);
  alone = byItself;
  current = song;
  queue = list;
  at = i;
  $("#player").hidden = false;
  document.body.classList.add("has-player");
  $("#player-label").innerHTML = `<bdi>${esc(song.title)}</bdi>${song.artist ? ` — <bdi>${esc(song.artist)}</bdi>` : ""}`;
  paintPlayerWhy(song);
  paintQueue();
  mark(song);
  if (song.rec) await playRec(song, my);
  else await playSpotify(song, my);
  // The next one is part of what was asked for: have it ready.
  if (my === turn && next() && next().rec) recAudio(next().rec).catch(() => {});
}

export function close() {
  turn++;
  clearTimeout(waiting);
  try {
    if (controller) controller.pause();
  } catch {}
  if (!controller) $("#player-embed").innerHTML = "";
  stopAudio();
  $("#player").hidden = true;
  document.body.classList.remove("has-player");
  paintPlayerWhy(null);
  mark(null);
  current = null;
  queue = [];
  at = 0;
}

/** Re-mark the playing row after a screen is redrawn. */
export const remark = () => mark(current);

export const nowPlaying = () => current;

export function initPlayer() {
  $("#player-embed").insertAdjacentHTML("beforebegin", `<button class="player-why" id="player-why" aria-expanded="false" hidden></button>`);
  $("#player-why").addEventListener("click", (e) => e.currentTarget.setAttribute("aria-expanded", e.currentTarget.getAttribute("aria-expanded") !== "true"));
  // A line arrives with the song it belongs to, or is changed while it plays.
  onChange((w) => (w === "whys" || w === "profiles") && current && paintPlayerWhy(current));
  $("#player-embed").insertAdjacentHTML(
    "afterend",
    `<div class="player-rec" id="player-rec" hidden>
       <span id="pr-cover"></span>
       <button class="pr-play" id="pr-play" aria-label="Play">▶</button>
       <div class="pr-mid">
         <p class="pr-note" id="pr-note" aria-live="polite" hidden></p>
         <div id="pr-line"><input type="range" id="pr-seek" min="0" max="1000" step="1" value="0" aria-label="Where in the song" /><small id="pr-time"></small></div>
       </div>
     </div>
     <div class="player-queue" id="player-queue" hidden>
       <button class="player-prev" id="player-prev" aria-label="Previous"><span aria-hidden="true">◂</span></button>
       <button class="player-next" id="player-next" hidden></button>
       <small id="player-at"></small>
     </div>`,
  );
  $("#player-close").addEventListener("click", close);
  $("#player-next").addEventListener("click", goNext);
  $("#player-prev").addEventListener("click", goBack);
  $("#pr-play").addEventListener("click", () => {
    if (state === "loading") return;
    if (state === "failed") return play(queue, at);
    if (audio.paused) start();
    else audio.pause();
  });
  $("#pr-seek").addEventListener("input", (e) => {
    if (!range) return;
    // The very end counts as "over": stop just short of it.
    audio.currentTime = Math.min(range.from + (e.target.value / 1000) * (range.to - range.from), range.to - 0.1);
    paintTime(audio.currentTime);
  });
  audio.addEventListener("playing", () => range && paintRec("playing"));
  audio.addEventListener("pause", () => range && state === "playing" && paintRec("paused"));
}

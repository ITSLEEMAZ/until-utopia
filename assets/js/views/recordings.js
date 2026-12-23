/* "My recordings": Maz's list in the admin sheet, adding one, and choosing one
   (all of it, or a part) for a letter or a date. Nena's app never loads this file. */
import { S } from "../state.js";
import { $, $$, esc, ask, toast, openSheet, isDenied } from "../ui.js";
import { NAMES } from "../config.js";
import { dayKey, fmtKey } from "../time.js";
import { pickSong, songRow } from "../songs.js";
import { close as closePlayer, playRange, cue } from "../player.js";
import {
  listRecordings,
  recordingSong,
  editRecording,
  deleteRecording,
  checkFile,
  saveRecording,
  cancelUpload,
  upload,
  recClip,
  letterUse,
  dayUse,
  fmtSize,
  fmtTime,
} from "../recordings.js";

let box = null;
let list = null; // null = not loaded yet
let onList = () => {};

/** What the other admin sections need: id → recording. */
export const recordingsById = () => new Map((list || []).map((r) => [r.id, r]));

export async function loadList() {
  try {
    list = await listRecordings();
  } catch (e) {
    console.warn("recordings", e);
    if (!list) list = [];
    if (isDenied(e)) {
      const el = box && $("#rc-list", box);
      if (el) el.innerHTML = `<p class="muted small">Not ready yet: the new firestore.rules need publishing first.</p>`;
      return list;
    }
  }
  paint();
  onList();
  return list;
}

const cover = (s) => (s.cover ? `<img src="${esc(s.cover)}" alt="" width="40" height="40" loading="lazy" />` : `<span class="cover-blank" aria-hidden="true">♪</span>`);
const row = (r) => `<button class="pick-row" data-rec="${esc(r.id)}">${cover(r.song)}<span><b>${esc(r.name || r.song.title)}</b><small>${esc(r.song.title)} · ${fmtTime(r.duration)}</small></span></button>`;

/* ---------------- the section ---------------- */

export function mountRecordings(el, { changed = () => {} } = {}) {
  box = el;
  onList = changed;
  el.innerHTML = `
    <p class="muted small">${esc(NAMES.nena)} never sees this list. A recording stays locked until a letter or a day that uses it opens.</p>
    <button class="btn btn-primary" id="rc-add">Add a recording</button>
    <div id="rc-up" class="rc-up" hidden></div>
    <div class="song-results" id="rc-list"></div>
    <p class="muted small" id="rc-space"></p>`;
  $("#rc-add", el).onclick = addSheet;
  $("#rc-list", el).addEventListener("click", (e) => {
    const b = e.target.closest("[data-rec]");
    const r = b && list.find((x) => x.id === b.dataset.rec);
    if (r) editSheet(r);
  });
  paint();
  paintUpload();
  loadList();
}

function paint() {
  const el = box && $("#rc-list", box);
  if (!el) return;
  el.innerHTML = list === null ? `<p class="muted small none">looking…</p>` : list.length ? list.map(row).join("") : `<p class="muted small none">Nothing here yet.</p>`;
  $("#rc-space", box).textContent = list && list.length ? `${fmtSize(list.reduce((a, r) => a + r.size, 0))} used, of about 1 GB` : "";
}

function paintUpload() {
  const el = box && $("#rc-up", box);
  if (!el) return;
  el.hidden = !upload;
  $("#rc-add", box).disabled = !!upload;
  if (!upload) return (el.innerHTML = "");
  const p = Math.round(upload.part * 100);
  if (!el.firstChild) {
    el.innerHTML = `<p class="small" id="rc-pct"></p><progress max="100" aria-label="Upload"></progress><p class="muted small">Keep this page open.</p><button class="link small">cancel</button>`;
    $("button", el).onclick = () => {
      cancelUpload();
      $("#rc-pct", el).textContent = "cancelling…";
    };
  }
  if (!upload.cancelled) $("#rc-pct", el).textContent = `Saving… ${p}%`;
  $("progress", el).value = p;
}

/* ---------------- adding ---------------- */

function songLine(song) {
  return song
    ? `<div class="pick-row pick-row--static">${cover(song)}<span><b>${esc(song.title)}</b><small>${esc(song.artist)}</small></span></div><button class="link small" data-song>change the song</button>`
    : `<button class="btn btn-quiet" data-song>Choose the song</button>`;
}

function addSheet() {
  let file = null;
  let song = null;
  let look = 0;
  const sheet = openSheet(
    `<h3 class="sheet-title">Add a recording</h3>
     <label class="field"><span>The file (.m4a or .mp3, up to 10 MB)</span><input type="file" id="rc-file" accept=".m4a,.mp3,audio/mp4,audio/x-m4a,audio/mpeg" /></label>
     <div id="rc-hear"></div>
     <div class="field"><span>Which song are you singing?</span><div id="rc-song"></div></div>
     <label class="field"><span>A name for you <span class="muted">(only you see it)</span></span><input id="rc-name" maxlength="80" autocomplete="off" /></label>
     <p class="form-msg" id="rc-msg" role="alert"></p>
     <button class="btn btn-primary btn-block" id="rc-save" disabled>Save</button>`,
    { label: "Add a recording", onClose: () => file && URL.revokeObjectURL(file.url) },
  );
  const el = sheet.el;
  const msg = $("#rc-msg", el);
  const ready = () => ($("#rc-save", el).disabled = !(file && song));
  const paintSong = () => {
    $("#rc-song", el).innerHTML = songLine(song);
    $("[data-song]", el).onclick = async () => {
      const s = await pickSong({ title: "The song you're singing" });
      if (s) song = s;
      paintSong();
      ready();
    };
  };
  paintSong();
  $("#rc-file", el).onchange = async (e) => {
    const f = e.target.files[0];
    const my = ++look;
    if (file) URL.revokeObjectURL(file.url);
    file = null;
    ready();
    $("#rc-hear", el).innerHTML = "";
    msg.textContent = "";
    if (!f) return;
    $("#rc-hear", el).innerHTML = `<p class="muted small">listening to it…</p>`;
    try {
      const got = await checkFile(f);
      if (my !== look || !el.isConnected) return URL.revokeObjectURL(got.url);
      file = got;
      $("#rc-hear", el).innerHTML = `<audio controls preload="metadata" src="${got.url}"></audio><p class="muted small">${fmtTime(got.duration)} · ${fmtSize(f.size)}</p>`;
      $("audio", el).onplay = closePlayer;
      if (!$("#rc-name", el).value) $("#rc-name", el).value = f.name.replace(/\.[^.]+$/, "").slice(0, 80);
    } catch (err) {
      if (my !== look) return;
      $("#rc-hear", el).innerHTML = "";
      msg.textContent = err.code ? err.message : "This file can't be played. Use an .m4a or .mp3 file.";
      e.target.value = "";
    }
    ready();
  };
  $("#rc-save", el).onclick = async () => {
    if (!navigator.onLine) return void (msg.textContent = "No connection right now. Try again when you're back online.");
    const data = { ...file, song, name: $("#rc-name", el).value.trim() };
    const done = saveRecording(data, paintUpload);
    sheet.close();
    paintUpload();
    box && $("#rc-up", box).scrollIntoView({ block: "center" });
    try {
      await done;
      toast("Saved");
    } catch (e) {
      console.warn("upload", e);
      toast(e.code === "cancelled" ? "Cancelled. Nothing was kept." : isDenied(e) ? "Couldn't save. The new rules may not be published yet." : "The upload stopped. Nothing was kept; try again.");
    }
    paintUpload();
    loadList();
  };
}

/* ---------------- changing, deleting ---------------- */

function usedBy(r) {
  const today = dayKey();
  const out = [];
  for (const k of Object.keys(r.uses || {}).sort()) {
    const l = S.letters.find((x) => letterUse(x.id) === k);
    if (l) out.push(`the letter “${l.title}”`);
    else if (k.startsWith(dayUse("")) && k.slice(4) >= today) out.push(`the song for ${fmtKey(k.slice(4))}`);
  }
  return out;
}

function editSheet(r) {
  let song = r.song;
  const used = usedBy(r);
  const sheet = openSheet(
    `<h3 class="sheet-title">${esc(r.name || r.song.title)}</h3>
     ${songRow(recordingSong(r))}
     <p class="muted small">${fmtTime(r.duration)} · ${fmtSize(r.size)}${used.length ? ` · used in ${esc(used.join(", "))}` : " · not used yet"}</p>
     <label class="field"><span>A name for you <span class="muted">(only you see it)</span></span><input id="rc-name" maxlength="80" autocomplete="off" value="${esc(r.name)}" /></label>
     <div class="field"><span>The song</span><div id="rc-song"></div></div>
     <div class="row-actions"><button class="btn btn-quiet" id="rc-del">Delete</button><button class="btn btn-primary" id="rc-save">Save</button></div>`,
    { label: "A recording" },
  );
  const el = sheet.el;
  const paintSong = () => {
    $("#rc-song", el).innerHTML = songLine(song);
    $("[data-song]", $("#rc-song", el)).onclick = async () => {
      song = (await pickSong({ title: "The song you're singing" })) || song;
      paintSong();
    };
  };
  paintSong();
  const run = async (what, done) => {
    if (!navigator.onLine) return toast("No connection right now. Try again when you're back online.");
    $("#rc-del", el).disabled = $("#rc-save", el).disabled = true;
    try {
      await what();
      sheet.close();
      toast(done);
      loadList();
    } catch (e) {
      console.warn("recording", e);
      $("#rc-del", el).disabled = $("#rc-save", el).disabled = false;
      toast("Didn't save. Try again.");
    }
  };
  $("#rc-save", el).onclick = () => run(() => editRecording(r.id, { name: $("#rc-name", el).value.trim(), song }), "Saved");
  $("#rc-del", el).onclick = async () => {
    const letters = used.filter((u) => u.startsWith("the letter")).length;
    const days = used.length - letters;
    const after = [letters && (letters > 1 ? "The letters stay, without the song." : "The letter stays, without the song."), days && (days > 1 ? "Those days go on without it." : "That day goes on without it.")].filter(Boolean).join(" ");
    const detail = used.length
      ? `It's used in ${used.join(", ")}. ${after} This can't be undone.`
      : "Nothing uses it. This can't be undone.";
    if (!(await ask("Delete this recording?", { yes: "Delete it", detail }))) return;
    closePlayer();
    run(() => deleteRecording(r.id), "Deleted");
  };
}

/* ---------------- choosing one ---------------- */

/** Resolves a song with `rec` (and `start`, `end` for a part), or null. */
export function chooseRecording({ parts = false } = {}) {
  return new Promise((resolve) => {
    let picked = null;
    const sheet = openSheet(`<h3 class="sheet-title">My recordings</h3><div class="song-results" id="cr-list"><p class="muted small none">looking…</p></div>`, {
      label: "My recordings",
      onClose: () => resolve(picked),
    });
    loadList().then((all) => {
      const el = $("#cr-list", sheet.el);
      el.innerHTML = all.length ? all.map(row).join("") : `<p class="muted small none">Nothing here yet. Add one in the admin sheet, under My recordings.</p>`;
      $$("[data-rec]", el).forEach(
        (b) =>
          (b.onclick = async () => {
            const r = all.find((x) => x.id === b.dataset.rec);
            picked = parts ? await choosePart(r) : recordingSong(r);
            if (picked) sheet.close();
          }),
      );
    });
  });
}

const MIN = 1;

function choosePart(r) {
  return new Promise((resolve) => {
    let result = null;
    let part = false;
    const len = r.duration;
    const at = { start: 0, end: len };
    const player = new Audio();
    let unwatch = () => {};
    let turn = 0;
    const stop = () => {
      turn++;
      unwatch();
      player.pause();
      const b = $("#pt-play", sheet.el);
      if (b) b.innerHTML = `<span aria-hidden="true">▶</span> Play it`;
      $("#pt-now", sheet.el).hidden = true;
    };
    const bars = (r.wave || []).map((v, i) => `<rect x="${i * 2}" y="${50 - Math.max(v, 3) / 2}" width="1.3" height="${Math.max(v, 3)}" />`).join("");
    const nudge = (k, name) => `
      <div class="pt-side"><span class="meta">${name}</span><b id="pt-${k}-t"></b>
        <span class="pt-nudge"><button class="btn btn-quiet" data-nudge="${k}" data-by="-1" aria-label="${name} one second earlier">−</button><button class="btn btn-quiet" data-nudge="${k}" data-by="1" aria-label="${name} one second later">+</button></span></div>`;
    const sheet = openSheet(
      `<h3 class="sheet-title">${esc(r.song.title)}</h3>
       <div class="chips" role="radiogroup" aria-label="How much of it">
         <button class="chip on" role="radio" aria-checked="true" data-part="">All of it</button>
         <button class="chip" role="radio" aria-checked="false" data-part="1">A part</button>
       </div>
       <div class="pt-wave" id="pt-wave">
         <svg viewBox="0 0 ${WAVE_W(r)} 100" preserveAspectRatio="none" aria-hidden="true"><g class="pt-dim">${bars}</g></svg>
         <svg class="pt-lit" id="pt-lit" viewBox="0 0 ${WAVE_W(r)} 100" preserveAspectRatio="none" aria-hidden="true"><g>${bars}</g></svg>
         <i class="pt-now" id="pt-now" hidden></i>
         <button class="pt-handle pt-start" id="pt-start" role="slider" aria-label="Start" aria-orientation="horizontal"></button>
         <button class="pt-handle pt-end" id="pt-end" role="slider" aria-label="End" aria-orientation="horizontal"></button>
       </div>
       <div class="pt-sides" id="pt-sides">${nudge("start", "Start")}${nudge("end", "End")}</div>
       <p class="muted small" id="pt-len"></p>
       <div class="row-actions"><button class="btn btn-quiet" id="pt-play"></button><button class="btn btn-primary" id="pt-use">Use it</button></div>
       <p class="form-msg" id="pt-msg" role="alert"></p>`,
      {
        label: "All of it, or a part",
        onClose: () => {
          stop();
          player.removeAttribute("src");
          resolve(result);
        },
      },
    );
    const el = sheet.el;
    const wave = $("#pt-wave", el);
    const round = (v) => Math.round(v * 100) / 100;
    const move = (k, v) => {
      if (k === "start") at.start = round(Math.min(Math.max(0, v), at.end - MIN));
      else at.end = round(Math.max(Math.min(len, v), at.start + MIN));
      stop();
      paint();
    };
    const paint = () => {
      wave.classList.toggle("whole", !part);
      $("#pt-sides", el).hidden = !part;
      const from = part ? at.start : 0;
      const to = part ? at.end : len;
      $("#pt-lit", el).style.clipPath = `inset(0 ${100 - (to / len) * 100}% 0 ${(from / len) * 100}%)`;
      for (const k of ["start", "end"]) {
        const h = $(`#pt-${k}`, el);
        h.hidden = !part;
        h.style.left = `${(at[k] / len) * 100}%`;
        h.setAttribute("aria-valuemin", k === "start" ? 0 : round(at.start + MIN));
        h.setAttribute("aria-valuemax", k === "start" ? round(at.end - MIN) : len);
        h.setAttribute("aria-valuenow", at[k]);
        h.setAttribute("aria-valuetext", fmtTime(at[k]));
        $(`#pt-${k}-t`, el).textContent = fmtTime(at[k]);
      }
      $("#pt-len", el).textContent = part ? `${fmtTime(Math.floor(to + 0.05) - Math.floor(from + 0.05))} of ${fmtTime(len)}` : fmtTime(len);
    };
    $$("[data-part]", el).forEach(
      (b) =>
        (b.onclick = () => {
          part = !!b.dataset.part;
          $$("[data-part]", el).forEach((x) => {
            x.classList.toggle("on", x === b);
            x.setAttribute("aria-checked", x === b);
          });
          stop();
          paint();
        }),
    );
    $$("[data-nudge]", el).forEach((b) => (b.onclick = () => move(b.dataset.nudge, at[b.dataset.nudge] + Number(b.dataset.by))));
    for (const k of ["start", "end"]) {
      const h = $(`#pt-${k}`, el);
      h.onpointerdown = (e) => {
        e.preventDefault();
        h.focus({ preventScroll: true });
        h.setPointerCapture(e.pointerId);
        const w = wave.getBoundingClientRect();
        const grab = e.clientX - (w.left + (at[k] / len) * w.width);
        h.onpointermove = (m) => move(k, ((m.clientX - grab - w.left) / w.width) * len);
        h.onpointerup = h.onpointercancel = () => (h.onpointermove = null);
      };
      h.onkeydown = (e) => {
        const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
        if (by) move(k, at[k] + by * (e.shiftKey ? 0.1 : 1));
        else if (e.key === "Home") move(k, 0);
        else if (e.key === "End") move(k, len);
        else return;
        e.preventDefault();
      };
    }
    $("#pt-play", el).onclick = async () => {
      if (!player.paused) return stop();
      closePlayer();
      stop();
      const my = turn;
      const b = $("#pt-play", el);
      const msg = $("#pt-msg", el);
      msg.textContent = "";
      const from = part ? at.start : 0;
      const to = part ? at.end : len;
      try {
        const clip = await recClip(r.id, from, to, (p) => my === turn && (b.textContent = p > 0 && p < 1 ? `loading ${Math.round(p * 100)}%` : "loading…"));
        if (my !== turn) return;
        await cue(player, clip.url, clip.from);
        if (my !== turn) return;
        const now = $("#pt-now", el);
        unwatch = playRange(player, clip.from, clip.to, { tick: (t) => ((now.hidden = false), (now.style.left = `${((t - clip.from + from) / len) * 100}%`)), end: stop });
        await player.play();
        b.innerHTML = `<span aria-hidden="true">❚❚</span> Stop`;
      } catch (e) {
        if (my !== turn) return;
        stop();
        msg.textContent = e.name === "NotAllowedError" ? "It's loaded. Tap play once more." : navigator.onLine ? "Couldn't play it right now." : "No connection right now.";
      }
    };
    $("#pt-use", el).onclick = () => {
      const s = recordingSong(r);
      result = part && (at.start > 0 || at.end < len) ? { ...s, start: at.start, end: at.end } : s;
      sheet.close();
    };
    stop();
    paint();
  });
}
const WAVE_W = (r) => Math.max(1, (r.wave || []).length * 2);

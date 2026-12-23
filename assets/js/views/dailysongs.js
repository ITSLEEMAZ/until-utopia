/* "Our songs" in Maz's admin sheet: the playlist and his recordings in one list. Which may come up
   by themselves, opening and removing them, songs for set dates, and a look at the next two weeks. */
import { S } from "../state.js";
import { $, $$, esc, ask, toast, openSheet } from "../ui.js";
import { toSong } from "../playlist.js";
import { RECORDINGS } from "../config.js";
import { dayKey, addDays, fmtKey } from "../time.js";
import { pickSong, songRow, ourSongs, songFilters, filterSongs, coverHtml, recMark } from "../songs.js";
import { listSongOn, setSongOn, onIds, removedIds, nextTurn, isRec, recId, withSwitches, withDate, withRemoved, withBack } from "../daily.js";
import { saveDaily } from "../dailysave.js";
import { deleteRecording } from "../recordings.js";
import { mountUploads, recordings, recordingsById, recsNote, editSheet, lossOf, loadList } from "./recordings.js";

const AHEAD = 14;
const KEEP = "Keep at least one playlist song on. It plays if a recording can't.";
const NO_NET = "No connection right now. Try again when you're back online.";
let box;
let switches = {}; // not saved yet: { key: true | false }
let picked = null; // a Set of keys while choosing several
let by = "";
let busy = false;

const current = () => (S.settings && S.settings.dailySongs) || {};
const all = () => ourSongs(RECORDINGS ? recordings() || [] : []);
const n = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/* A recording's date holds only its id: the names come from his list. */
const named = (s) => {
  if (!s.rec) return s;
  const r = recordingsById().get(s.rec);
  return r ? { ...r.song, rec: s.rec, note: r.name } : { rec: s.rec, title: "a recording", artist: "" };
};
const lines = (s) => `<span><b>${esc(s.title)}</b><small>${esc(s.artist)}${recMark(s)}</small></span>`;

async function save(change, done) {
  if (busy) return false;
  if (!navigator.onLine) return void toast(NO_NET);
  busy = true;
  try {
    await saveDaily(change);
    toast(done);
    return true;
  } catch (e) {
    console.warn("daily songs", e);
    toast(e.message === "none on" ? KEEP : "Didn't save. Try again.");
    return false;
  } finally {
    busy = false;
    paintDailySongs();
  }
}

export function mountDailySongs(el) {
  box = el;
  switches = {};
  picked = null;
  by = "";
  el.innerHTML = `
    <div id="a-recs" ${RECORDINGS ? "" : "hidden"}></div>
    <p class="muted small">A song that's on comes up by itself, and each plays once before any comes back. One that's off can still be picked or put in a letter. New recordings start off.</p>
    <label class="field"><span class="sr-only">Search our songs</span><input type="search" id="ds-q" autocomplete="off" placeholder="title or artist" /></label>
    ${songFilters({ recordings: RECORDINGS })}
    <div class="song-results os-list" id="ds-list"></div>
    <p class="muted small" id="ds-count" aria-live="polite"></p>
    <p class="form-msg" id="ds-msg" role="alert"></p>
    <div class="row-actions" id="ds-acts"></div>
    <details class="fold" id="ds-gone" hidden><summary></summary><div></div></details>

    <h3 class="mini-title">A song for a date</h3>
    <p class="muted small">If ${S.p.otherHtml} picks one for that day too, both play: each of you hears the other's first.</p>
    <label class="field"><span>Date</span><input type="date" id="ds-date" /></label>
    <button class="btn btn-quiet" id="ds-pick">Choose the song</button>
    <div id="ds-dates"></div>

    <h3 class="mini-title">The next ${AHEAD} days</h3>
    <div id="ds-ahead"></div>`;
  $("#ds-date", el).min = dayKey();
  $("#ds-q", el).addEventListener("input", () => paintList(true));
  filterSongs(el, (k) => {
    by = k;
    paintList(true);
  });
  $("#ds-list", el).addEventListener("click", (e) => {
    const flipIt = e.target.closest("[data-flip]");
    const sel = e.target.closest("[data-sel]");
    const open = e.target.closest("[data-open]");
    if (flipIt) flip(flipIt.dataset.flip);
    else if (sel) choose(sel);
    else if (open) openSong(open.dataset.open);
  });
  $("#ds-acts", el).addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) acts[b.id]();
  });
  $("#ds-gone", el).addEventListener("click", (e) => {
    const b = e.target.closest("[data-back]");
    if (b) save((old) => withBack(old, b.dataset.back), "Back in the list, switched off.").then(paintDailySongs);
  });
  $("#ds-pick", el).onclick = async () => {
    const day = $("#ds-date", box).value;
    if (!day || day < dayKey()) return toast("Pick a day from today on.");
    const song = await pickSong({ title: `The song for ${fmtKey(day)}`, recordings: "whole" });
    if (song && (await save((old) => withDate(old, day, song.rec ? { rec: song.rec } : song), `Set for ${fmtKey(day)}`)) && $("#ds-date", box)) $("#ds-date", box).value = "";
  };
  if (RECORDINGS) mountUploads($("#a-recs", el), { changed: paintDailySongs });
  paintDailySongs();
}

/* ---------------- on and off ---------------- */

const isOn = (key, on) => (key in switches ? switches[key] : on.has(key));

function flip(key) {
  if (busy) return;
  const on = onIds();
  const next = !isOn(key, on);
  if (!next && !isRec(key) && all().filter((s) => !s.rec && isOn(s.key, on)).length <= 1) return toast(KEEP);
  if (next === on.has(key)) delete switches[key];
  else switches[key] = next;
  // Only this row changes, so the list keeps its place and the focus stays.
  $$("[data-flip]", box).forEach((b) => b.dataset.flip === key && b.setAttribute("aria-checked", next));
  paintCount();
  paintAhead();
}

const acts = {
  "ds-undo": () => {
    switches = {};
    paintDailySongs();
  },
  "ds-save": async () => {
    const mine = switches;
    if (await save((old) => withSwitches(old, mine), "Saved. It starts tomorrow.")) switches = {};
    paintDailySongs();
  },
  "ds-many": () => {
    picked = new Set();
    paintDailySongs();
    $("#ds-stop", box).focus({ preventScroll: true });
  },
  "ds-stop": () => {
    picked = null;
    paintDailySongs();
    $("#ds-many", box).focus({ preventScroll: true });
  },
  "ds-rm": () => remove([...picked]),
};

function choose(b) {
  if (busy) return;
  const key = b.dataset.sel;
  picked.has(key) ? picked.delete(key) : picked.add(key);
  b.setAttribute("aria-checked", picked.has(key));
  paintCount();
}

/* ---------------- opening one ---------------- */

function openSong(key) {
  if (isRec(key)) {
    const r = recordingsById().get(recId(key));
    return r && editSheet(r);
  }
  const s = all().find((x) => x.key === key);
  if (!s) return;
  const turn = nextTurn(key);
  const who = [...new Set(s.by)].map((k) => (k === (S.p.isMaz ? "M" : "N") ? "you" : S.p.otherHtml)).join(" and ");
  const sheet = openSheet(
    `<h3 class="sheet-title">A song</h3>
     ${songRow(toSong(s))}
     <p class="muted small">Added by ${who}. ${turn ? (turn === dayKey() ? "It's today's song." : `It comes up by itself on ${esc(fmtKey(turn))}.`) : "It doesn't come up by itself."}</p>
     <button class="btn btn-quiet btn-block" id="os-rm">Remove</button>`,
    { label: s.title },
  );
  $("#os-rm", sheet.el).onclick = async () => {
    if (await remove([key])) sheet.close();
  };
}

/* ---------------- removing ---------------- */

async function remove(keys) {
  if (busy || !keys.length) return false;
  if (!navigator.onLine) return void toast(NO_NET);
  const list = all().filter((s) => keys.includes(s.key));
  const songs = list.filter((s) => !s.rec);
  const recs = list.filter((s) => s.rec).map((s) => recordingsById().get(s.rec));
  if (!list.length) return false;
  const on = onIds();
  if (songs.length && ![...on].some((k) => !isRec(k) && !songs.some((s) => s.key === k))) return void toast(KEEP);

  const hers = songs.filter((s) => s.by.includes("N"));
  const one = list.length === 1;
  const detail = [];
  if (songs.length) {
    const it = songs.length === 1;
    detail.push(`${one ? "It" : it ? "The song" : "The songs"} won't come up ${it ? "by itself" : "by themselves"} from tomorrow, and neither of you will see ${it ? "it" : "them"} when choosing a song. ${it ? "It stays" : "They stay"} in letters, set dates and past days that already use ${it ? "it" : "them"}, and still ${it ? "plays" : "play"} there.`);
    if (hers.length) detail.push(`${one ? `${S.p.other} added this one.` : `${S.p.other} added ${hers.length === songs.length ? (it ? "it" : "all of them") : `${hers.length} of them`}: ${hers.map((s) => s.title).join(", ")}.`} ${S.p.other} isn't told.`);
  }
  if (recs.length) {
    detail.push(`${recs.length === 1 ? "The recording is" : "The recordings are"} deleted for good: ${recs.map((r) => r.song.title).join(", ")}. This can't be undone.`);
    for (const r of recs) {
      const loss = lossOf(r);
      if (loss) detail.push(`“${r.song.title}”: ${loss}`);
    }
  }
  const what = [songs.length && `remove ${n(songs.length, "song")}`, recs.length && `delete ${n(recs.length, "recording")}`].filter(Boolean).join(" and ");
  const yes = recs.length ? (songs.length ? "Remove and delete" : "Delete") : "Remove";
  if (!(await ask(one ? `Remove “${list[0].title}”?` : `${what[0].toUpperCase()}${what.slice(1)}?`, { yes, detail }))) return false;
  if (busy) return false;

  busy = true;
  const msg = $("#ds-msg", box);
  const failed = [];
  const did = { songs: 0, recs: 0 };
  let why = "";
  msg.textContent = "";
  paintCount();
  if (songs.length)
    try {
      await saveDaily((old) => withRemoved(old, songs.map((s) => s.key)));
      did.songs = songs.length;
    } catch (e) {
      console.warn("remove", e);
      if (e.message === "none on") why = KEEP;
      failed.push(...songs);
    }
  for (const [i, r] of recs.entries()) {
    const b = $("#ds-rm", box);
    if (b && recs.length > 1) b.textContent = `Deleting ${i + 1} of ${recs.length}…`;
    try {
      await deleteRecording(r.id);
      did.recs++;
    } catch (e) {
      console.warn("delete", e);
      failed.push(list.find((s) => s.rec === r.id));
    }
  }
  busy = false;
  for (const s of list) if (!failed.includes(s)) delete switches[s.key];
  if (picked) picked = failed.length ? new Set(failed.map((s) => s.key)) : null;
  const done = [did.songs && `${n(did.songs, "song")} removed`, did.recs && `${n(did.recs, "recording")} deleted`].filter(Boolean).join(", ");
  if (failed.length && msg.isConnected) msg.textContent = `${done ? `${done}. ` : ""}These are still here: ${failed.map((s) => s.title).join(", ")}. ${why || "Try again."}`;
  toast(failed.length ? done || "Didn't save. Try again." : one ? (recs.length ? "Deleted" : "Removed") : done);
  if (recs.length) await loadList();
  paintDailySongs();
  return !failed.length;
}

/* ---------------- drawing ---------------- */

function paintList(fromTop = false) {
  const el = $("#ds-list", box);
  if (!el) return;
  const on = onIds();
  const top = fromTop ? 0 : el.scrollTop;
  const was = el.contains(document.activeElement) && { ...document.activeElement.dataset };
  const list = all().filter((s) => s.fits(by, $("#ds-q", box).value));
  const text = (s) => `${coverHtml(s)}<span><b>${esc(s.title)}</b><small>${esc(s.artist)}${recMark(s)}</small></span>`;
  el.innerHTML =
    (recsNote() ? `<p class="muted small none">${recsNote()}</p>` : "") +
    (list
      .map((s) =>
        picked
          ? `<button class="pick-row" role="checkbox" aria-checked="${picked.has(s.key)}" data-sel="${esc(s.key)}"><i class="os-tick" aria-hidden="true"></i>${text(s)}</button>`
          : `<div class="os-row"><button class="pick-row" data-open="${esc(s.key)}">${text(s)}</button><button class="os-switch" role="switch" aria-checked="${isOn(s.key, on)}" data-flip="${esc(s.key)}" aria-label="${esc(s.title)} can come up by itself"><i class="toggle" aria-hidden="true"></i></button></div>`,
      )
      .join("") || `<p class="muted small none">${by === "R" && !$("#ds-q", box).value.trim() ? "No recordings yet." : "Nothing by that name here."}</p>`);
  el.scrollTop = top;
  if (was) {
    const same = $$("button", el).find((b) => (was.open && b.dataset.open === was.open) || (was.flip && b.dataset.flip === was.flip) || (was.sel && b.dataset.sel === was.sel));
    if (same) same.focus({ preventScroll: true });
  }
}

function paintCount() {
  const el = $("#ds-count", box);
  if (!el) return;
  const on = onIds();
  const waiting = Object.keys(switches).length;
  const list = all();
  const space = (recordings() || []).length ? ` · ${recsNote("space")}` : "";
  el.textContent = `${list.filter((s) => isOn(s.key, on)).length} of ${list.length} on${waiting ? ` · ${n(waiting, "change")} not saved yet` : ""}${space}`;
  const mode = picked ? "many" : "one";
  const box2 = $("#ds-acts", box);
  if (box2.dataset.mode !== mode) {
    box2.dataset.mode = mode;
    box2.innerHTML = picked
      ? `<button class="btn btn-quiet" id="ds-stop">Cancel</button><button class="btn btn-primary" id="ds-rm"></button>`
      : `<button class="btn btn-primary" id="ds-save">Save the list</button><button class="btn btn-quiet" id="ds-undo">Undo</button><button class="btn btn-quiet" id="ds-many">Select several</button>`;
  }
  if (picked) {
    const r = [...picked].filter(isRec).length;
    const s = picked.size - r;
    $("#ds-rm", box).textContent = picked.size ? `Remove ${[s && n(s, "song"), r && n(r, "recording")].filter(Boolean).join(" and ")}` : "Remove";
    $("#ds-rm", box).disabled = busy || !picked.size;
    $("#ds-stop", box).disabled = busy;
  } else $("#ds-save", box).disabled = $("#ds-undo", box).disabled = !waiting;
}

function paintGone() {
  const el = $("#ds-gone", box);
  if (!el) return;
  const gone = ourSongs([], { removed: true });
  el.hidden = !gone.length;
  $("summary", el).textContent = `Removed songs (${gone.length})`;
  $("div", el).innerHTML = gone
    .map((s) => `<div class="os-row"><div class="pick-row">${coverHtml(s)}<span><b>${esc(s.title)}</b><small>${esc(s.artist)}</small></span></div><button class="link small os-back" data-back="${esc(s.key)}" aria-label="Put back ${esc(s.title)}">put back</button></div>`)
    .join("");
}

function paintDates() {
  const el = $("#ds-dates", box);
  if (!el) return;
  const today = dayKey();
  const dates = Object.entries(current().dates || {})
    .filter(([d]) => d >= today)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  el.innerHTML = dates
    .map(
      ([day, s]) => `<div class="day-row"><small>${esc(fmtKey(day))}</small>${lines(named(s))}
        <button class="link small" data-undate="${esc(day)}" aria-label="Remove the song for ${esc(fmtKey(day))}">remove</button></div>`,
    )
    .join("");
  $$("[data-undate]", el).forEach(
    (b) =>
      (b.onclick = async () => {
        const day = b.dataset.undate;
        if (await ask(`Remove the song for ${fmtKey(day)}?`, { yes: "Remove" })) save((old) => withDate(old, day, null), "Removed");
      }),
  );
}

/* Shows switches that aren't saved yet too, so he can see what they would do.
   Nena's pick is only ever today's: one she made ahead (the opening song) is a surprise. */
function paintAhead() {
  const el = $("#ds-ahead", box);
  if (!el) return;
  let daily = current();
  if (Object.keys(switches).length)
    try {
      daily = withSwitches(daily, switches);
    } catch {}
  const today = dayKey();
  let html = "";
  for (let i = 0; i < AHEAD; i++) {
    const day = addDays(today, i);
    const set = setSongOn(day, daily);
    // In the order he hears them.
    const hers = !i && S.today === day && S.songOfDay && S.songOfDay.song;
    const rows = [hers && [hers, `${S.p.other}'s pick`], set && [named(set), "set by you"]].filter(Boolean);
    if (!rows.length) rows.push([named(listSongOn(day, daily)), "from the list"]);
    rows.forEach(([s, from], k) => {
      html += `<div class="day-row${rows.length > 1 && !k ? " day-more" : ""}"><small>${k ? "" : i ? esc(fmtKey(day)) : "today"}</small>${lines(s)}<small class="from">${esc(from)}</small></div>`;
    });
  }
  el.innerHTML = html;
}

export function paintDailySongs() {
  if (!box || !box.isConnected || busy) return;
  const gone = removedIds();
  for (const k of Object.keys(switches)) if (gone.has(k)) delete switches[k];
  paintList();
  paintCount();
  paintGone();
  paintDates();
  paintAhead();
}

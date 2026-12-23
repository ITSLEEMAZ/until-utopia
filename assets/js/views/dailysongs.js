/* "Daily songs" in Maz's admin sheet: which songs may come up by themselves,
   songs for set dates, and a look at the next two weeks. */
import { S } from "../state.js";
import { $, $$, esc, ask, toast } from "../ui.js";
import { UNIQUE } from "../playlist.js";
import { dayKey, addDays, fmtKey, midnightOf } from "../time.js";
import { NAMES } from "../config.js";
import { pickSong } from "../songs.js";
import { listSongOn, setSongOn, onIds, withSwitches, withDate } from "../daily.js";
import { readUses, writeUses, dayUse } from "../recordings.js";
import { recordingsById } from "./recordings.js";
import { db, doc, runTransaction, Timestamp } from "../fb.js";

const AHEAD = 14;
let box;
let switches = {}; // not saved yet: { id: true | false }
let busy = false;

const current = () => (S.settings && S.settings.dailySongs) || {};
const cover = (s) => (s.cover ? `<img src="${esc(s.cover)}" alt="" width="40" height="40" loading="lazy" />` : `<span class="cover-blank" aria-hidden="true">♪</span>`);

/* A recording's date holds only its id: the names come from his list. */
const named = (s) => {
  if (!s.rec) return s;
  const r = recordingsById().get(s.rec);
  return r ? { ...r.song, rec: s.rec } : { rec: s.rec, title: "a recording", artist: "" };
};
const lines = (s) => `<span><b>${esc(s.title)}</b><small>${esc(s.artist)}${s.rec ? ` <span class="rec-mark">recording</span>` : ""}</small></span>`;

/* Reads the newest copy, changes it, writes only this one field. Needs a connection.
   `day`: this is about that date's song, so recordings open and lock with it. */
async function save(change, done, day = "") {
  if (busy) return false;
  if (!navigator.onLine) return void toast("No connection right now. Try again when you're back online.");
  busy = true;
  try {
    const ref = doc(db, "settings", "main");
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const old = (snap.exists() && snap.data().dailySongs) || {};
      const next = change(old);
      const was = day && old.dates && old.dates[day] && old.dates[day].rec;
      const now = day && next.dates[day] && next.dates[day].rec;
      const wasUses = was && was !== now && (await readUses(tx, was));
      const nowUses = now && (await readUses(tx, now));
      if (now && !nowUses) throw new Error("recording gone");
      tx.set(ref, { dailySongs: next }, { mergeFields: ["dailySongs"] });
      if (wasUses) writeUses(tx, was, wasUses, { remove: [dayUse(day)] });
      if (nowUses) writeUses(tx, now, nowUses, { add: { [dayUse(day)]: Timestamp.fromDate(midnightOf(day)) } });
    });
    toast(done);
    return true;
  } catch (e) {
    console.warn("daily songs", e);
    toast(e.message === "none on" ? "Keep at least one song on." : "Didn't save. Try again.");
    return false;
  } finally {
    busy = false;
  }
}

export function mountDailySongs(el) {
  box = el;
  switches = {};
  el.innerHTML = `
    <h3 class="mini-title">Songs that can come up by themselves</h3>
    <p class="muted small">Each one plays once before any comes back. An off song can still be picked or put in a letter. Changes start tomorrow.</p>
    <label class="field"><span class="sr-only">Search the songs</span><input type="search" id="ds-q" autocomplete="off" placeholder="title or artist" /></label>
    <div class="song-results" id="ds-list"></div>
    <p class="muted small" id="ds-count" aria-live="polite"></p>
    <div class="row-actions">
      <button class="btn btn-primary" id="ds-save">Save the list</button>
      <button class="btn btn-quiet" id="ds-undo">Undo</button>
    </div>

    <h3 class="mini-title">A song for a date</h3>
    <p class="muted small">If ${esc(NAMES.nena)} picks one for that day too, both play: each of you hears the other's first.</p>
    <label class="field"><span>Date</span><input type="date" id="ds-date" /></label>
    <button class="btn btn-quiet" id="ds-pick">Choose the song</button>
    <div id="ds-dates"></div>

    <h3 class="mini-title">The next ${AHEAD} days</h3>
    <div id="ds-ahead"></div>`;
  $("#ds-date", el).min = dayKey();
  $("#ds-q", el).addEventListener("input", paintList);
  $("#ds-list", el).addEventListener("click", (e) => {
    const b = e.target.closest("[data-id]");
    if (b) flip(b.dataset.id);
  });
  $("#ds-undo", el).onclick = () => {
    switches = {};
    paintDailySongs();
  };
  $("#ds-save", el).onclick = async () => {
    const mine = switches;
    if (await save((old) => withSwitches(old, mine), "Saved. It starts tomorrow.")) switches = {};
    paintDailySongs();
  };
  $("#ds-pick", el).onclick = async () => {
    const day = $("#ds-date", box).value;
    if (!day || day < dayKey()) return toast("Pick a day from today on.");
    const song = await pickSong({ title: `The song for ${fmtKey(day)}`, recordings: "whole" });
    if (song && (await save((old) => withDate(old, day, song.rec ? { rec: song.rec } : song), `Set for ${fmtKey(day)}`, day)) && $("#ds-date", box)) $("#ds-date", box).value = "";
  };
  paintDailySongs();
}

const isOn = (id, on) => (id in switches ? switches[id] : on.has(id));

function flip(id) {
  if (busy) return;
  const on = onIds();
  const next = !isOn(id, on);
  if (!next && UNIQUE.filter((s) => isOn(s.id, on)).length <= 1) return toast("Keep at least one song on.");
  if (next === on.has(id)) delete switches[id];
  else switches[id] = next;
  // Only this row changes, so the list keeps its place and the focus stays.
  $$(`[data-id="${id}"]`, box).forEach((b) => b.setAttribute("aria-checked", next));
  paintCount();
  paintAhead();
}

function paintList() {
  const el = $("#ds-list", box);
  if (!el) return;
  const on = onIds();
  const n = $("#ds-q", box).value.trim().toLowerCase();
  const top = el.scrollTop;
  const list = UNIQUE.filter((s) => (s.title + " " + s.artist).toLowerCase().includes(n));
  el.innerHTML = list.length
    ? list
        .map(
          (s) => `<button class="pick-row" role="switch" aria-checked="${isOn(s.id, on)}" data-id="${esc(s.id)}">
            ${cover(s)}<span><b>${esc(s.title)}</b><small>${esc(s.artist)}</small></span><i class="toggle" aria-hidden="true"></i>
          </button>`,
        )
        .join("")
    : `<p class="muted small none">Nothing by that name in our playlist.</p>`;
  el.scrollTop = top;
}

function paintCount() {
  const el = $("#ds-count", box);
  if (!el) return;
  const on = onIds();
  const waiting = Object.keys(switches).length;
  const count = UNIQUE.filter((s) => isOn(s.id, on)).length;
  el.textContent = `${count} of ${UNIQUE.length} on${waiting ? ` · ${waiting} change${waiting === 1 ? "" : "s"} not saved yet` : ""}`;
  $("#ds-save", box).disabled = $("#ds-undo", box).disabled = !waiting;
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
        if (await ask(`Remove the song for ${fmtKey(day)}?`, { yes: "Remove" })) save((old) => withDate(old, day, null), "Removed", day);
      }),
  );
}

/* Shows switches that aren't saved yet too, so he can see what they would do.
   Nena's pick is only ever today's: one she made ahead (the opening song) is a surprise. */
function paintAhead() {
  const el = $("#ds-ahead", box);
  if (!el) return;
  const daily = Object.keys(switches).length ? withSwitches(current(), switches) : current();
  const today = dayKey();
  let html = "";
  for (let i = 0; i < AHEAD; i++) {
    const day = addDays(today, i);
    const set = setSongOn(day, daily);
    // In the order he hears them.
    const hers = !i && S.today === day && S.songOfDay && S.songOfDay.song;
    const rows = [hers && [hers, `${NAMES.nena}'s pick`], set && [named(set), "set by you"]].filter(Boolean);
    if (!rows.length) rows.push([listSongOn(day, daily), "from the list"]);
    rows.forEach(([s, from], k) => {
      html += `<div class="day-row${rows.length > 1 && !k ? " day-more" : ""}"><small>${k ? "" : i ? esc(fmtKey(day)) : "today"}</small>${lines(s)}<small class="from">${esc(from)}</small></div>`;
    });
  }
  el.innerHTML = html;
}

export function paintDailySongs() {
  if (!box || !box.isConnected) return;
  paintList();
  paintCount();
  paintDates();
  paintAhead();
}

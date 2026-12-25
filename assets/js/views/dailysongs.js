/* "Our songs" in Maz's admin sheet: the playlist and his recordings in one list. Which may come up
   by themselves, opening and removing them, songs for set dates, and a look at the next two weeks. */
import { S, birthdayAt } from "../state.js";
import { $, $$, esc, ask, toast, openSheet, toggleRow } from "../ui.js";
import { toSong } from "../playlist.js";
import { RECORDINGS } from "../config.js";
import { dayKey, addDays, fmtKey } from "../time.js";
import { pickSongs, songRow, ourSongs, songFilters, filterSongs, rowText, underTitle, adderChoice } from "../songs.js";
import { listSongOn, setSongsOn, onIds, removedIds, nextTurn, isRec, recId, adderOf, withAdder, withSwitches, withDate, withRemoved, withBack, lastOn } from "../daily.js";
import { herPicks, pickKey } from "../picks.js";
import { saveDaily } from "../dailysave.js";
import { deleteRecording, isMarked } from "../recordings.js";
import { mountWhy } from "../whys.js";
import { mountUploads, recordings, recordingsById, recsNote, editSheet, lossOf, loadList } from "./recordings.js";

const AHEAD = 14;
const FEW = 14; // days: fewer songs than that come back often enough to say so
const KEEP = "Keep at least one song on.";
const BACK_TO_PLAYLIST = "Nothing else is on, so the days go back to songs from the playlist.";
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
  return r ? { ...r.song, rec: s.rec, note: r.name } : { rec: s.rec, title: "a song of yours", artist: "" };
};
const lines = (s) => `<span><b>${esc(s.title)}</b>${underTitle(s)}</span>`;

async function save(change, done, how) {
  if (busy) return false;
  if (!navigator.onLine) return void toast(NO_NET);
  busy = true;
  try {
    await saveDaily(change, how);
    toast(done);
    return true;
  } catch (e) {
    console.warn("daily songs", e);
    toast(e.message === "none on" ? KEEP : e.message === "none left" ? "Leave at least one playlist song out of her birthday. It plays when one of your own can't." : e.message === "recording gone" ? "One of these songs isn't there any more. Take it out and save again." : "Didn't save. Try again.");
    return false;
  } finally {
    busy = false;
    paintDailySongs();
  }
}

/** Switches he flipped and hasn't saved? */
export const songsUnsaved = () => Object.keys(switches).length > 0;

export function mountDailySongs(el) {
  box = el;
  switches = {};
  picked = null;
  by = "";
  el.innerHTML = `
    <div id="a-recs" ${RECORDINGS ? "" : "hidden"}></div>
    <p class="muted small">A song that's on comes up by itself, and each plays once before any comes back. One that's off can still be picked or put in a letter. Songs you add are on from the next day, unless you say otherwise.</p>
    <label class="field"><span class="sr-only">Search our songs</span><input type="search" id="ds-q" autocomplete="off" placeholder="title or artist" /></label>
    ${songFilters()}
    <div class="song-results os-list" id="ds-list"></div>
    <p class="muted small" id="ds-count" aria-live="polite"></p>
    <p class="small" id="ds-few" hidden></p>
    <p class="form-msg" id="ds-msg" role="alert"></p>
    <div class="row-actions" id="ds-acts"></div>
    <details class="fold" id="ds-gone" hidden><summary></summary><div></div></details>

    <h3 class="mini-title">Songs for a date</h3>
    <p class="muted small">If ${S.p.otherHtml} picks some for that day too, they all play: each of you hears the other's first.</p>
    <label class="field"><span>Date</span><input type="date" id="ds-date" /></label>
    <button class="btn btn-quiet" id="ds-pick">Choose the songs</button>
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
    if (b && b.id) acts[b.id](b);
    else if (b)
      setAdder($("#ds-acts", box), [...picked], b.dataset.who).then((ok) => {
        if (ok && box.isConnected) acts["ds-stop"]();
      });
  });
  $("#ds-gone", el).addEventListener("click", (e) => {
    const b = e.target.closest("[data-back]");
    if (b) save((old) => withBack(old, b.dataset.back), "Back in the list, switched off.").then(paintDailySongs);
  });
  $("#ds-pick", el).onclick = async () => {
    const day = $("#ds-date", box).value;
    if (!day || day < dayKey()) return toast("Pick a day from today on.");
    if ((await pickFor(day)) && $("#ds-date", box)) $("#ds-date", box).value = "";
  };
  if (RECORDINGS) mountUploads($("#a-recs", el), { changed: paintDailySongs });
  paintDailySongs();
}

/** Choosing, changing or taking away the songs of a day. */
export const pickFor = (day) =>
  pickSongs({
    title: `The songs for ${fmtKey(day)}`,
    recordings: "whole",
    picked: setSongsOn(day),
    draft: day,
    save: async (songs) => (await mayBeNow(day, songs)) && (await mayBeEarly(day, songs)) && save((old) => withDate(old, day, songs), songs.length ? `Set for ${fmtKey(day)}` : `${fmtKey(day)} gets its song by itself`),
  });

const NOW = "The songs for today change for both of you right away.";
/** Today's change at once, before it opens too. */
async function mayBeNow(day, songs) {
  const keys = (list) => list.map(pickKey).join();
  return day !== dayKey() || keys(songs) === keys(setSongsOn(day)) || ask("Change today?", { yes: "Change it", detail: NOW });
}

/** One marked for her birthday, about to be set for a day before it: he's asked once. */
async function mayBeEarly(day, songs) {
  const birthday = birthdayAt();
  if (birthday && day >= dayKey(birthday)) return true;
  const had = new Set(setSongsOn(day).map(pickKey));
  const early = songs.filter((s) => isMarked(pickKey(s)) && !had.has(pickKey(s))).map((s) => named(s).title);
  if (!early.length) return true;
  return ask(early.length === 1 ? `“${early[0]}” is for her birthday. Set it for ${fmtKey(day)} anyway?` : `${early.length} of these are for her birthday. Set them for ${fmtKey(day)} anyway?`, {
    yes: "Set anyway",
    detail: `${early.length > 1 ? `${early.join(", ")}. ` : ""}That day comes before her birthday, so she'd hear ${early.length === 1 ? "it" : "them"} early.`,
  });
}

/* ---------------- on and off ---------------- */

const isOn = (key, on) => !isMarked(key) && (key in switches ? switches[key] : on.has(key));
const setSwitch = (key, next, on) => {
  if (next === on.has(key)) delete switches[key];
  else switches[key] = next;
};

function flip(key) {
  if (busy) return;
  const on = onIds();
  const next = !isOn(key, on);
  setSwitch(key, next, on);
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
  "ds-all": () => {
    const keys = shown().map((s) => s.key);
    const every = keys.every((k) => picked.has(k));
    keys.forEach((k) => (every ? picked.delete(k) : picked.add(k)));
    $$("[data-sel]", box).forEach((b) => b.setAttribute("aria-checked", picked.has(b.dataset.sel)));
    paintCount();
  },
  "ds-on": () => switchPicked(true),
  "ds-off": () => switchPicked(false),
  "ds-bday": async () => {
    const keys = [...picked];
    if ((await setMark(keys, !keys.every(isMarked))) && box.isConnected && picked) acts["ds-stop"]();
  },
};

/** Like tapping each switch: nothing is saved yet. Those for her birthday stay off. */
function switchPicked(next) {
  if (busy) return;
  const on = onIds();
  const keys = [...picked].filter((k) => !isMarked(k));
  const kept = picked.size - keys.length;
  keys.forEach((k) => setSwitch(k, next, on));
  picked = null;
  paintDailySongs();
  if (next && kept) toast(`${n(kept, "song")} for her birthday ${kept === 1 ? "stays" : "stay"} off.`);
  const to = $("#ds-save", box);
  (to.disabled ? $("#ds-many", box) : to).focus({ preventScroll: true });
}

function choose(b) {
  if (busy) return;
  const key = b.dataset.sel;
  picked.has(key) ? picked.delete(key) : picked.add(key);
  b.setAttribute("aria-checked", picked.has(key));
  paintCount();
}

/* ---------------- who added it ---------------- */

const adderName = (who) => (who === "B" ? `${S.p.nameOf(S.p.mazUid)} and ${S.p.nameOf(S.p.nenaUid)}` : S.p.nameOf(who === "N" ? S.p.nenaUid : S.p.mazUid));
/** What it is for all of them, or "" when they differ. */
const sameAdder = (keys) => (new Set(keys.map((k) => adderOf(k))).size === 1 ? adderOf(keys[0]) : "");
function paintChoice(el, now) {
  $$("[data-who]", el).forEach((b) => {
    b.classList.toggle("on", b.dataset.who === now);
    b.setAttribute("aria-checked", b.dataset.who === now);
  });
}
/** One tap saves, on its own: switches that aren't saved yet stay as they are. */
async function setAdder(el, keys, who) {
  if (busy || !keys.length || sameAdder(keys) === who) return false;
  paintChoice(el, who);
  const ok = await save((old) => withAdder(old, keys, who), `${keys.length > 1 ? `${keys.length} songs a` : "A"}dded by ${adderName(who)}`);
  if (!ok) paintChoice(el, sameAdder(keys));
  return ok;
}
/* ---------------- for her birthday ---------------- */

/** One tap saves this too. It goes off from tomorrow, and unmarking leaves it off. */
async function setMark(keys, on) {
  if (busy || !keys.length) return false;
  if (!navigator.onLine) return void toast(NO_NET);
  if (on && lastOn(keys) && !(await ask(keys.length === 1 ? "Keep this one for her birthday?" : "Keep these for her birthday?", { yes: "Keep", detail: BACK_TO_PLAYLIST }))) return false;
  const many = keys.length > 1;
  const today = on && keys.some((k) => nextTurn(k) === dayKey());
  const done = on ? `${many ? `${keys.length} songs f` : "F"}or her birthday. ${many ? "They won't come up by themselves" : "It won't come up by itself"}${today ? " from tomorrow" : ""}.` : `Not for her birthday any more. ${many ? "They stay" : "It stays"} off.`;
  const ok = await save((old) => old, done, { mark: { keys, on } });
  if (ok) for (const k of keys) delete switches[k];
  paintDailySongs();
  return ok;
}

const turnText = (key) => {
  const turn = nextTurn(key);
  return turn ? (turn === dayKey() ? "It's today's song." : `It comes up by itself on ${fmtKey(turn)}.`) : "It doesn't come up by itself.";
};
/** The choices in a song's own sheet. */
const choiceFor = (key) => ({
  turn: turnText(key),
  html: `<div class="why-block" data-why></div>
    <p class="field-name">Added by</p>${adderChoice(adderOf(key))}
    ${toggleRow("bday", "For her birthday", "It stays out of the daily songs. Only you see this.", isMarked(key))}`,
  mount: (el) => {
    const why = () => mountWhy($("[data-why]", el), key, paintDailySongs);
    why();
    // Who added it says who may write why. A line being written stays as it is.
    $$("[data-who]", el).forEach((b) => (b.onclick = () => setAdder(el, [key], b.dataset.who).then((ok) => ok && !$(".why-form", el) && why())));
    const b = $("[data-k=bday]", el);
    b.onclick = async () => {
      const on = !isMarked(key);
      b.setAttribute("aria-checked", on);
      await setMark([key], on);
      b.setAttribute("aria-checked", isMarked(key));
      const t = $("[data-turn]", el);
      if (t) t.textContent = turnText(key);
    };
  },
  // The list was drawn again meanwhile: back to the same row.
  closed: () => {
    const b = $$("[data-open]", box).find((x) => x.dataset.open === key);
    if (b) b.focus({ preventScroll: true });
  },
});

/* ---------------- opening one ---------------- */

function openSong(key) {
  if (isRec(key)) {
    const r = recordingsById().get(recId(key));
    return r && editSheet(r, choiceFor(key));
  }
  const s = all().find((x) => x.key === key);
  if (!s) return;
  const by = choiceFor(key);
  const sheet = openSheet(
    `<h3 class="sheet-title">A song</h3>
     ${songRow(toSong(s))}
     <p class="muted small" data-turn>${esc(turnText(key))}</p>
     ${by.html}
     <button class="btn btn-quiet btn-block" id="os-rm">Remove</button>`,
    { label: s.title, onClose: by.closed },
  );
  by.mount(sheet.el);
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

  const hers = list.filter((s) => s.by.includes("N"));
  const one = list.length === 1;
  const detail = [];
  if (songs.length) {
    const it = songs.length === 1;
    detail.push(`${one ? "It" : it ? "The song" : "The songs"} won't come up ${it ? "by itself" : "by themselves"} from tomorrow, and neither of you will see ${it ? "it" : "them"} when choosing a song. ${it ? "It stays" : "They stay"} in letters, set dates and past days that already use ${it ? "it" : "them"}, and still ${it ? "plays" : "play"} there. You can put ${it ? "it" : "them"} back from Removed songs.`);
  }
  if (recs.length) {
    detail.push(`${one ? "This is a song you sang. Deleting it is" : recs.length === 1 ? `You sang one of them: ${recs[0].song.title}. Deleting it is` : `You sang ${songs.length ? `${recs.length} of them` : "these"}: ${recs.map((r) => r.song.title).join(", ")}. Deleting them is`} for good; ${recs.length === 1 ? "it" : "they"} can't be put back.`);
    for (const r of recs) {
      const loss = lossOf(r);
      if (loss) detail.push(`“${r.song.title}”: ${loss}`);
    }
  }
  if (lastOn(keys)) detail.push(BACK_TO_PLAYLIST);
  if (hers.length) detail.push(`${one ? `${S.p.other} added this one.` : `${S.p.other} added ${hers.length === list.length ? "all of them" : `${hers.length} of them`}: ${hers.map((s) => s.title).join(", ")}.`} ${S.p.other} isn't told.`);
  const yes = recs.length ? (songs.length ? "Remove and delete" : "Delete") : "Remove";
  if (!(await ask(one ? `${recs.length ? "Delete" : "Remove"} “${list[0].title}”?` : `${songs.length ? "Remove" : "Delete"} ${n(list.length, "song")}?`, { yes, detail }))) return false;
  if (busy) return false;

  busy = true;
  const msg = $("#ds-msg", box);
  const failed = [];
  const did = { songs: 0, recs: 0 };
  msg.textContent = "";
  paintCount();
  if (songs.length)
    try {
      await saveDaily((old) => withRemoved(old, songs.map((s) => s.key)));
      did.songs = songs.length;
    } catch (e) {
      console.warn("remove", e);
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
  const done = did.songs + did.recs ? `${n(did.songs + did.recs, "song")} ${did.songs ? "removed" : "deleted"}` : "";
  if (failed.length && msg.isConnected) msg.textContent = `${done ? `${done}. ` : ""}These are still here: ${failed.map((s) => s.title).join(", ")}. Try again.`;
  toast(failed.length ? done || "Didn't save. Try again." : one ? (recs.length ? "Deleted" : "Removed") : done);
  if (recs.length) await loadList();
  paintDailySongs();
  return !failed.length;
}

/* ---------------- drawing ---------------- */

/** What the filter and the search leave. */
const shown = () => all().filter((s) => s.fits(by, $("#ds-q", box).value));

function paintList(fromTop = false) {
  const el = $("#ds-list", box);
  if (!el) return;
  const on = onIds();
  const top = fromTop ? 0 : el.scrollTop;
  const was = el.contains(document.activeElement) && { ...document.activeElement.dataset };
  const list = shown();
  el.innerHTML =
    (recsNote() ? `<p class="muted small none">${recsNote()}</p>` : "") +
    (list
      .map((s) =>
        picked
          ? `<button class="pick-row" role="checkbox" aria-checked="${picked.has(s.key)}" data-sel="${esc(s.key)}"><i class="os-tick" aria-hidden="true"></i>${rowText(s)}${s.bday ? "" : `<small class="os-state">${isOn(s.key, on) ? "on" : "off"}</small>`}</button>`
          : `<div class="os-row"><button class="pick-row" data-open="${esc(s.key)}">${rowText(s)}</button>${s.bday ? "" : `<button class="os-switch" role="switch" aria-checked="${isOn(s.key, on)}" data-flip="${esc(s.key)}" aria-label="${esc(s.title)} can come up by itself"><i class="toggle" aria-hidden="true"></i></button>`}</div>`,
      )
      .join("") || `<p class="muted small none">Nothing by that name here.</p>`);
  el.scrollTop = top;
  if (was) {
    const same = $$("button", el).find((b) => (was.open && b.dataset.open === was.open) || (was.flip && b.dataset.flip === was.flip) || (was.sel && b.dataset.sel === was.sel));
    if (same) same.focus({ preventScroll: true });
  }
  if (picked) paintCount(); // "select all shown" goes by what's shown
}

function paintCount() {
  const el = $("#ds-count", box);
  if (!el) return;
  const on = onIds();
  const waiting = Object.keys(switches).length;
  const list = all();
  const space = (recordings() || []).length ? ` · ${recsNote("space")}` : "";
  const count = list.filter((s) => isOn(s.key, on)).length;
  el.textContent = `${count} of ${list.length} on${waiting ? ` · ${n(waiting, "change")} not saved yet` : ""}${space}`;
  const few = $("#ds-few", box);
  few.textContent = !recordings() || count >= FEW ? "" : count ? (count === 1 ? "With one song on, it plays every day." : `With ${count} songs on, each comes back every ${count} days.`) : waiting ? KEEP : "Nothing is on, so the days play songs from the playlist.";
  few.hidden = !few.textContent;
  const mode = picked ? "many" : "one";
  const box2 = $("#ds-acts", box);
  if (box2.dataset.mode !== mode) {
    box2.dataset.mode = mode;
    box2.innerHTML = picked
      ? `<div class="os-who"><button class="link small" id="ds-all"></button></div>
         <button class="btn btn-primary" id="ds-on">Switch on</button><button class="btn btn-primary" id="ds-off">Switch off</button>
         <button class="btn btn-quiet" id="ds-bday"></button>
         <div class="os-who"><p class="field-name">Added by</p>${adderChoice("")}</div>
         <button class="btn btn-quiet" id="ds-stop">Cancel</button><button class="btn btn-quiet" id="ds-rm"></button>`
      : `<button class="btn btn-primary" id="ds-save">Save the list</button><button class="btn btn-quiet" id="ds-undo">Undo</button><button class="btn btn-quiet" id="ds-many">Select several</button>`;
  }
  if (picked) {
    paintChoice(box2, sameAdder([...picked]));
    $$("[data-who]", box2).forEach((b) => (b.disabled = busy || !picked.size));
    const keys = shown().map((s) => s.key);
    const every = keys.length && keys.every((k) => picked.has(k));
    $("#ds-all", box).textContent = every ? "Select none of these" : `Select all shown (${keys.length})`;
    $("#ds-all", box).disabled = busy || !keys.length;
    $("#ds-on", box).disabled = $("#ds-off", box).disabled = $("#ds-bday", box).disabled = busy || !picked.size;
    $("#ds-bday", box).textContent = picked.size && [...picked].every(isMarked) ? "Not for her birthday" : "For her birthday";
    $("#ds-rm", box).textContent = picked.size ? `Remove ${n(picked.size, "song")}` : "Remove";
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
    .map((s) => `<div class="os-row"><div class="pick-row">${rowText(s)}</div><button class="link small os-back" data-back="${esc(s.key)}" aria-label="Put back ${esc(s.title)}">put back</button></div>`)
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
      ([day]) => `<div class="day-row day-set"><small>${esc(fmtKey(day))}</small><div>${setSongsOn(day).map((s) => lines(named(s))).join("")}</div>
        <span><button class="link small" data-date="${esc(day)}" aria-label="Change the songs for ${esc(fmtKey(day))}">change</button><button class="link small" data-undate="${esc(day)}" aria-label="Remove the songs for ${esc(fmtKey(day))}">remove</button></span></div>`,
    )
    .join("");
  $$("[data-date]", el).forEach((b) => (b.onclick = () => pickFor(b.dataset.date)));
  $$("[data-undate]", el).forEach(
    (b) =>
      (b.onclick = async () => {
        const day = b.dataset.undate;
        if (await ask(`Remove the ${setSongsOn(day).length > 1 ? `${setSongsOn(day).length} songs` : "song"} for ${fmtKey(day)}?`, { yes: "Remove", detail: day === dayKey() ? NOW : "" })) save((old) => withDate(old, day, null), "Removed");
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
    // In the order he hears them.
    const hers = !i && S.today === day ? herPicks(S.songOfDay) : [];
    const mine = setSongsOn(day, daily).filter((s) => s.rec || !hers.some((h) => h.id === s.id));
    const all = [...hers.map((s) => [s, `${S.p.other}'s pick`]), ...mine.map((s) => [named(s), "set by you"])];
    if (!all.length) all.push([named(listSongOn(day, daily)), "from the list"]);
    const rows = all.length > 4 ? all.slice(0, 3) : all;
    rows.forEach(([s, from], k) => {
      html += `<div class="day-row${k < rows.length - 1 || all.length > rows.length ? " day-more" : ""}"><small>${k ? "" : i ? esc(fmtKey(day)) : "today"}</small>${lines(s)}<small class="from">${esc(from)}</small></div>`;
    });
    if (all.length > rows.length) html += `<div class="day-row"><small></small><small>and ${all.length - rows.length} more</small></div>`;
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

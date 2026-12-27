/* Maz's recordings: adding, changing and deleting them, and choosing one (all of it, or a part).
   The list itself is in "Our songs" (dailysongs.js). */
import { S } from "../state.js";
import { $, $$, esc, ask, toast, openSheet, isDenied, toggleRow } from "../ui.js";
import { okCover, mountPicture, squarePicture, COVER } from "../picture.js";
import { dayKey, fmtKey } from "../time.js";
import { pickSong, songRow, coverHtml } from "../songs.js";
import { RECORDINGS } from "../config.js";
import { nextTurn, recKey, adderOf, lastOn, withSwitches } from "../daily.js";
import { saveDaily } from "../dailysave.js";
import { syncShelf } from "../shelf.js";
import { close as closePlayer, playRange, cue } from "../player.js";
import {
  listRecordings,
  recordingSong,
  editRecording,
  deleteRecording,
  checkFile,
  saveRecording,
  cancelUploads,
  roomForNext,
  uploadStops,
  evened,
  evenAll,
  stopEvening,
  uneven,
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

let locked = false; // the new rules aren't published yet
/** His recordings, newest first, or null before they've been read once. */
export const recordings = () => list;
/** What to say in place of them, or (`space`) how much room they take. */
export function recsNote(which = "") {
  if (which === "space") return `${fmtSize((list || []).reduce((a, r) => a + r.size, 0))} used, of about 1 GB`;
  if (!RECORDINGS) return "";
  return locked ? "Your own songs aren't ready yet: the new firestore.rules need publishing first." : list === null ? "looking for your songs…" : "";
}

export async function loadList() {
  try {
    list = await listRecordings();
    locked = false;
    syncShelf(); // what she can pick from follows it
  } catch (e) {
    console.warn("recordings", e);
    if (!list) list = [];
    locked = isDenied(e);
  }
  onList();
  paintEven();
  return list;
}

const cover = (s) => coverHtml({ cover: okCover(s.cover) });

/* ---------------- the top of "Our songs": adding, and what's on its way ---------------- */

export function mountUploads(el, { changed = () => {} } = {}) {
  box = el;
  onList = changed;
  el.innerHTML = `<button class="btn btn-primary" id="rc-add">Add your songs</button><div id="rc-up" class="rc-up" hidden></div><p class="small" id="rc-note" role="status"></p><div id="rc-even" class="rc-up" hidden></div>`;
  $("#rc-add", el).onclick = addSheet;
  paintUpload();
  paintEven();
  loadList();
}
/** Something he should still find when he looks again. */
const say = (text) => box && box.isConnected && ($("#rc-note", box).textContent = text);

/* What's on its way, or still waiting for him. */
function paintUpload() {
  const el = box && $("#rc-up", box);
  if (!el) return;
  const b = theBatch();
  $("#rc-add", box).disabled = !!(b && b.run) || !!even;
  paintEven();
  el.hidden = !b;
  if (!b) return (el.innerHTML = "");
  const now = b.run ? "run" : "wait";
  if (el.dataset.now !== now || !el.firstChild) {
    el.dataset.now = now;
    el.innerHTML = b.run
      ? `<p class="small" id="rc-pct"></p><progress max="100" aria-label="Upload"></progress><p class="muted small" id="rc-each" hidden></p><p class="muted small">Keep this page open.</p><button class="link small">cancel</button>`
      : `<p class="small" id="rc-left"></p><button class="btn btn-quiet" id="rc-see">See the list</button> <button class="link small" id="rc-drop">forget them</button>`;
    if (b.run) $("button", el).onclick = cancelBatch;
    else {
      $("#rc-see", el).onclick = reviewSheet;
      $("#rc-drop", el).onclick = async () => {
        const n = b.items.length;
        if (!(await ask(n > 1 ? `Forget these ${n} files?` : "Forget this file?", { yes: "Forget", detail: n > 1 ? "They aren't saved yet. The files themselves stay where they are." : "It isn't saved yet. The file itself stays where it is." }))) return;
        if (theBatch() !== b || b.run) return;
        batch = null;
        paintUpload();
      };
    }
  }
  if (!b.run) return ($("#rc-left", el).textContent = b.items.length > 1 ? `${b.items.length} files here aren't saved yet.` : "1 file here isn't saved yet.");
  // By size, of all that didn't fail. 100% would mean saved, and then this is gone.
  const { saved, items } = b.run;
  const count = items.filter((i) => i.state !== "failed");
  const size = (list) => list.reduce((a, i) => a + i.file.size, 0);
  const part = Math.min(99, Math.floor((count.reduce((a, i) => a + i.file.size * i.part, 0) / (size(count) || 1)) * 100));
  $("#rc-pct", el).textContent = b.run.cancelled ? "cancelling…" : `Saving… ${items.length > 1 ? `${saved} of ${items.length} saved · ` : ""}${part}%`;
  $("progress", el).value = part;
  const each = $("#rc-each", el);
  const going = items.length > 1 && !b.run.cancelled ? items.filter((i) => i.state === "save") : [];
  each.hidden = !going.length;
  each.innerHTML = going.map((i) => `<span><bdi>${esc(i.song.title)}</bdi><span>${Math.floor(i.part * 100)}%</span></span>`).join("");
}

/* ---------------- the same loudness for songs saved before ---------------- */

let even = null; // { at, of, stopping } while it's going on

function paintEven() {
  const el = box && $("#rc-even", box);
  if (!el) return;
  const n = uneven(list || []).length;
  el.hidden = !RECORDINGS || (!even && (!n || !!(batch && batch.run)));
  if (el.hidden) return;
  const now = even ? "run" : "wait";
  if (el.dataset.now !== now) {
    el.dataset.now = now;
    el.innerHTML = even
      ? `<p class="small" id="rc-ev"></p><progress aria-label="Evening out the volume"></progress><p class="muted small">Every song can still be played meanwhile. You can stop and go on another time.</p><button class="link small">stop</button>`
      : `<p class="small" id="rc-ev"></p><button class="btn btn-quiet">Even out the volume</button>`;
    $("button", el).onclick = even ? () => ((even.stopping = true), stopEvening(), paintEven()) : evenOut;
  }
  $("#rc-ev", el).textContent = !even ? `${recs(n)} may be louder or softer than the rest.` : even.stopping ? "stopping…" : `Evening out the volume… ${even.at + 1} of ${even.of}`;
  if (even) Object.assign($("progress", el), { max: even.of, value: even.at });
}

async function evenOut() {
  if (even || theBatch()?.run) return;
  if (!navigator.onLine) return toast(NO_NET);
  const ids = uneven(list || []).map((r) => r.id);
  const user = S.user;
  even = { at: 0, of: ids.length, stopping: false };
  say("");
  paintUpload();
  let out = null;
  try {
    out = await evenAll(ids, (at) => ((even.at = at), paintEven()));
  } catch (e) {
    console.warn("volume", e);
    out = { changed: 0, no: [], failed: 1, why: e };
  }
  const { stopping } = even;
  even = null;
  if (S.user !== user) return paintUpload();
  const names = out ? out.no.map((id) => recordingsById().get(id)).filter(Boolean).map((r) => `“${r.song.title}”`) : [];
  say(
    !out ? "Another tab is evening them out already."
    : [
        stopping ? "Stopped." : out.failed ? (navigator.onLine ? "Some couldn't be saved. Try again." : "The connection dropped. Go on when you're back online.") : "Done.",
        out.changed ? `${recs(out.changed)} changed.` : !stopping && !out.failed && !names.length && "They were fine already.",
        names.length && `${names.join(", ")} can't be changed and ${names.length > 1 ? "play as they were" : "plays as it was"}.`,
      ].filter(Boolean).join(" "),
  );
  paintUpload();
  loadList();
}

/* ---------------- adding ---------------- */

/* Title, artist and cover, his to change. "Fill in from a Spotify link" only saves typing. */
const detailsHtml = `
  <button type="button" class="btn btn-quiet btn-block" id="rc-fill">Fill in from a Spotify link</button>
  <label class="field"><span>Title</span><input id="rc-title" maxlength="120" autocomplete="off" /></label>
  <label class="field"><span>Artist <span class="muted">(optional)</span></span><input id="rc-artist" maxlength="120" autocomplete="off" /></label>
  <div class="field"><span>Cover <span class="muted">(optional, any picture or drawing)</span></span><div id="rc-cover"></div></div>`;

function mountDetails(el, song = {}, changed = () => {}) {
  const title = $("#rc-title", el);
  const artist = $("#rc-artist", el);
  let art = okCover(song.cover);
  let busy = false;
  let auto = { title: "", artist: "", cover: "" };
  title.value = song.title || "";
  artist.value = song.artist || "";
  title.oninput = changed;
  const paint = mountPicture($("#rc-cover", el), {
    name: "cover",
    limits: COVER,
    shown: () => cover({ cover: art }),
    has: () => !!art,
    set: (url) => void (art = url),
    working: (on) => {
      if (on !== busy) (busy = on), changed();
    },
  });
  $("#rc-fill", el).onclick = async () => {
    const s = await pickSong({ title: "Fill in from a Spotify link", link: true });
    if (!s) return;
    title.value = s.title.slice(0, 120);
    artist.value = s.artist.slice(0, 120);
    art = okCover(s.cover);
    paint();
    changed();
  };
  const read = () => ({ title: title.value.trim(), artist: artist.value.trim(), cover: art });
  /** Puts in what a file says about itself, but never over something he changed. */
  read.fill = (from) => {
    if (!title.value.trim() || title.value === auto.title) title.value = from.title;
    if (!artist.value.trim() || artist.value === auto.artist) artist.value = from.artist;
    if (!busy && art === auto.cover) (art = okCover(from.cover)), paint();
    auto = { ...from };
    changed();
  };
  read.done = () => !busy && !!title.value.trim();
  return read;
}

/* Before it's saved: does it join the daily songs, and is it for her birthday? The second one wins.
   `items()` is one, or all in the list; `changed` runs after a tap. */
const choiceHtml = `<div data-choices></div>`;
const comesUp = (i) => i.on && !i.bday;
function mountChoices(el, items, changed = () => {}) {
  const at = $("[data-choices]", el);
  const paint = () => {
    const list = items();
    const many = list.length > 1;
    const bdays = list.filter((i) => i.bday).length;
    const ons = list.filter(comesUp).length;
    const some = (n) => (many && n && n < list.length ? ` Now: ${n} of ${list.length}.` : "");
    const html =
      toggleRow("on", many ? "All can come up by themselves" : "Can come up by itself", bdays === list.length ? "Not while it's for her birthday." : `Among the daily songs, from the next day.${some(ons)}`, ons > 0 && ons === list.length - bdays, bdays === list.length) +
      toggleRow("bday", many ? "All for her birthday" : "For her birthday", `${many ? "They stay" : "It stays"} out of the daily songs. Only you see this.${some(bdays)}`, bdays === list.length);
    if (at.said === html) return;
    const focus = at.contains(document.activeElement) && document.activeElement.dataset.k;
    at.innerHTML = at.said = html;
    $$("[data-k]", at).forEach(
      (b) =>
        (b.onclick = () => {
          const v = b.getAttribute("aria-checked") !== "true";
          for (const i of items()) i[b.dataset.k] = v;
          paint();
          changed();
        }),
    );
    if (focus) $(`[data-k=${focus}]`, at).focus({ preventScroll: true });
  };
  paint();
  return paint;
}

const baseName = (f) => f.name.replace(/\.[^.]+$/, "").slice(0, 80);
const reason = (e) => (e.code ? e.message : "This file can't be played. Use an .m4a or .mp3 file.");
const NO_COVER = "Its cover couldn't be read, so it has none.";
const NO_LEVEL = "Its volume can't be evened out, so it plays as it is.";

/** Everything about a chosen file: its sound checked, and what its tags say.
    Afterwards only the file itself, the wave and the small cover are kept. */
async function lookAt(f) {
  const got = await checkFile(f);
  let tags = { title: "", artist: "", picture: null };
  let title = baseName(f);
  let note = "";
  try {
    const m = await import("../tags.js"); // only when he adds something
    title = m.nameToTitle(f.name);
    tags = await m.readTags(f);
  } catch (e) {
    console.warn("tags", e);
    note = "Its title, artist and cover couldn't be read.";
  }
  const song = { title: tags.title || title, artist: tags.artist, cover: "" };
  if (tags.picture)
    try {
      song.cover = await squarePicture(tags.picture, COVER);
    } catch {
      note = NO_COVER;
    }
  if (got.level && got.level.no) note = `${note} ${NO_LEVEL}`.trim();
  return { got, song, note };
}

function addSheet() {
  let file = null;
  let look = 0;
  const sheet = openSheet(
    `<h3 class="sheet-title">Add your songs</h3>
     <label class="field"><span>The file, or several at once (.m4a or .mp3, up to 10 MB each)</span><input type="file" id="rc-file" multiple accept=".m4a,.mp3,audio/mp4,audio/x-m4a,audio/mpeg" /></label>
     <div id="rc-hear"></div>
     ${detailsHtml}
     <label class="field"><span>A name for you <span class="muted">(only you see it)</span></span><input id="rc-name" maxlength="80" autocomplete="off" /></label>
     ${choiceHtml}
     <p class="form-msg" id="rc-msg" role="alert"></p>
     <button class="btn btn-primary btn-block" id="rc-save" disabled>Save</button>`,
    { label: "Add your songs", onClose: () => (look++, file && URL.revokeObjectURL(file.url)) },
  );
  const el = sheet.el;
  const msg = $("#rc-msg", el);
  const ready = () => ($("#rc-save", el).disabled = !(file && details.done()));
  const details = mountDetails(el, {}, ready);
  const choice = { on: true, bday: false };
  mountChoices(el, () => [choice]);
  let autoName = "";
  $("#rc-file", el).onchange = async (e) => {
    const f = e.target.files[0];
    if (e.target.files.length > 1) {
      const all = [...e.target.files];
      sheet.close();
      return addMany(all);
    }
    const my = ++look;
    if (file) URL.revokeObjectURL(file.url);
    file = null;
    ready();
    $("#rc-hear", el).innerHTML = "";
    msg.textContent = "";
    if (!f) return;
    $("#rc-hear", el).innerHTML = `<p class="muted small">listening to it…</p>`;
    try {
      const { got, song, note } = await lookAt(f);
      URL.revokeObjectURL(got.url);
      got.url = URL.createObjectURL(await evened(got.blob, got)); // as it will sound
      if (my !== look || !el.isConnected) return URL.revokeObjectURL(got.url);
      file = { ...got, file: f };
      const twin = (list || []).find((r) => same(r, { size: f.size, duration: got.duration }));
      $("#rc-hear", el).innerHTML = `<audio controls preload="metadata" src="${got.url}"></audio><p class="muted small">${fmtTime(got.duration)} · ${fmtSize(f.size)}</p>${twin ? `<p class="small">It looks like one you already have: “<bdi>${esc(twin.song.title)}</bdi>”.</p>` : ""}${note ? `<p class="small">${note}</p>` : ""}`;
      $("audio", el).onplay = closePlayer;
      details.fill(song);
      const n = $("#rc-name", el);
      if (!n.value || n.value === autoName) n.value = autoName = baseName(f);
    } catch (err) {
      if (my !== look) return;
      $("#rc-hear", el).innerHTML = "";
      msg.textContent = reason(err);
      e.target.value = "";
    }
    ready();
  };
  $("#rc-save", el).onclick = () => {
    if (!navigator.onLine) return void (msg.textContent = NO_NET);
    const { file: f, url, ...got } = file;
    const item = { ...newItem(f), ...choice, state: "ok", got, song: details(), name: $("#rc-name", el).value.trim(), back: true, alone: true };
    const b = theBatch() || newBatch();
    b.items.push(item);
    sheet.close();
    saveItems([item]);
  };
}

/* ---------------- several at once ---------------- */

const NO_NET = "No connection right now. Try again when you're back online.";
const MOST = 30;

/* Chosen files that aren't saved yet: { items, user, stops, reading, run }.
   It outlives its sheet and the admin page, but not the person signed in.
   An item: { id, file, state, why, got, song, name, note, on, bday, back }, and its state is
   wait → read → ok → save, or bad (the file) or failed (the upload). Saved ones leave the list. */
let batch = null;
let review = null; // the open list
let ids = 0;

const theBatch = () => {
  if (batch && (batch.user !== S.user || batch.stops !== uploadStops())) batch = null;
  return batch;
};
const newBatch = () => (batch = { items: [], user: S.user, stops: uploadStops(), reading: 0, run: null });
const newItem = (file) => ({ id: String(++ids), file, state: "wait", why: "", got: null, song: { title: "", artist: "", cover: "" }, name: baseName(file), note: "", on: true, bday: false });

/* The same sound: as many bytes, and as long. */
const same = (a, b) => a.size === b.size && Math.abs(a.duration - b.duration) < 0.1;
const sizeOf = (i) => ({ size: i.file.size, duration: i.got.duration });
/** Is it one he has, or one that's earlier in the list? "" when it isn't, or when he wants it anyway. */
function twinOf(b, item) {
  if (!item.got || item.back) return "";
  if ((list || []).some((r) => same(r, sizeOf(item)))) return "have";
  for (const i of b.items) {
    if (i === item) return "";
    if (i.got && same(sizeOf(i), sizeOf(item))) return "here";
  }
  return "";
}
/** Not the ones that can't be played. */
const usable = (b) => (b.items.some((i) => i.state !== "bad") ? b.items.filter((i) => i.state !== "bad") : b.items);
const toSave = (b) => b.items.filter((i) => (i.state === "ok" || i.state === "failed") && i.song.title && !twinOf(b, i));
const recs = (n) => `${n} song${n === 1 ? "" : "s"}`;

function addMany(files) {
  const b = theBatch() || newBatch();
  if (b.run) return;
  const room = MOST - b.items.length;
  b.items.push(...files.slice(0, room).map(newItem));
  b.full = files.length > room ? `Up to ${MOST} at once. The other ${files.length - room} can come after these.` : "";
  paintUpload();
  reviewSheet();
  readAll(b);
}

const READERS = 3; // files looked at together (checkFile() watches the memory)
async function readAll(b) {
  if (list === null) await loadList();
  while (theBatch() === b && b.reading < READERS && b.items.some((i) => i.state === "wait")) readSome(b);
  paintReview(); // also when he signed out meanwhile: it closes the list
}
async function readSome(b) {
  b.reading++;
  for (let item; theBatch() === b && (item = b.items.find((i) => i.state === "wait")); ) {
    item.state = "read";
    paintReview();
    try {
      const { got, song, note } = await lookAt(item.file);
      URL.revokeObjectURL(got.url);
      const { url, ...keep } = got;
      Object.assign(item, { got: keep, song, note, state: "ok" });
    } catch (e) {
      if (!e.code) console.warn("file", e);
      Object.assign(item, { state: "bad", why: reason(e), tooBig: e.code === "big" });
    }
  }
  b.reading--;
  paintReview();
}

function rowHtml(b, i) {
  const twin = i.state === "ok" || i.state === "failed" ? twinOf(b, i) : "";
  const doing = { wait: "waiting…", read: "listening to it…", save: "saving…" }[i.state];
  const line = doing || [i.song.artist && `<bdi>${esc(i.song.artist)}</bdi>`, i.got && fmtTime(i.got.duration), fmtSize(i.file.size)].filter(Boolean).join(" · ");
  const why = i.state === "bad" || i.state === "failed" ? i.why : twin ? (twin === "have" ? "Looks like one you already have. Left out." : "Looks like one that's already in this list. Left out.") : i.got && !i.song.title ? "It needs a title. Tap it to add one." : i.note;
  const plan = !i.got || twin ? "" : i.bday ? "for her birthday" : i.on ? "" : "stays off";
  const act = twin ? `<button class="link small" data-back>put it back</button>` : (i.state === "bad" && !i.tooBig) || i.state === "failed" ? `<button class="link small" data-again>try again</button>` : "";
  const name = (i.state !== "bad" && i.song.title) || i.file.name;
  return `<div class="rv-line"><button class="pick-row${twin ? " out" : ""}" data-open ${i.got && !b.run ? "" : "disabled"}>${cover(i.song)}<span><b>${esc(name)}</b><small>${line}</small>${plan ? `<small class="os-bday">${plan}</small>` : ""}</span></button>${b.run ? "" : `<button class="rv-x" data-x aria-label="Remove ${esc(name)} from the list">×</button>`}</div>${why ? `<p class="rv-why small">${esc(why)} ${b.run ? "" : act}</p>` : ""}`;
}

function reviewSheet() {
  const b = theBatch();
  if (!b || review) return;
  const sheet = openSheet(
    `<h3 class="sheet-title">Before they're saved</h3>
     <p class="muted small">Nothing is uploaded yet. Tap one to listen to it or change it.</p>
     <p class="small" id="rv-full" hidden></p>
     <div class="rv-list" id="rv-list"></div>
     ${choiceHtml}
     <p class="muted small" id="rv-size"></p>
     <p class="form-msg" id="rv-msg" role="alert"></p>
     <button class="btn btn-primary btn-block" id="rv-save" disabled></button>`,
    { label: "Before they're saved", onClose: () => ((review = null), paintUpload()) },
  );
  review = sheet;
  const el = sheet.el;
  sheet.paintChoices = mountChoices(el, () => usable(b), () => paintReview());
  $("#rv-list", el).onclick = (e) => {
    const line = e.target.closest("[data-item]");
    const i = line && b.items.find((x) => x.id === line.dataset.item);
    if (!i || b.run || theBatch() !== b) return;
    if (e.target.closest("[data-x]")) {
      const next = line.nextElementSibling || line.previousElementSibling;
      b.items = b.items.filter((x) => x !== i);
      b.full = "";
      if (!b.items.length) {
        batch = null;
        return sheet.close();
      }
      paintReview();
      const x = next && $("[data-x]", next);
      if (x) x.focus({ preventScroll: true });
    } else if (e.target.closest("[data-back]")) {
      i.back = true;
      paintReview();
    } else if (e.target.closest("[data-again]")) {
      if (i.state === "failed") return start([i]);
      Object.assign(i, { state: "wait", why: "" });
      paintReview();
      readAll(b);
    } else if (e.target.closest("[data-open]") && i.got) itemSheet(b, i);
  };
  const start = (items) => {
    if (!navigator.onLine) return void ($("#rv-msg", el).textContent = NO_NET);
    sheet.close();
    saveItems(items);
  };
  $("#rv-save", el).onclick = () => start(toSave(b));
  paintReview();
}

function paintReview() {
  const b = theBatch();
  if (!review) return;
  if (!b) return review.close();
  const el = review.el;
  const box = $("#rv-list", el);
  for (const old of [...box.children]) if (!b.items.some((i) => i.id === old.dataset.item)) old.remove();
  for (const i of b.items) {
    let line = $(`[data-item="${i.id}"]`, box);
    if (!line) {
      line = document.createElement("div");
      line.className = "rv-item";
      line.dataset.item = i.id;
      box.append(line);
    }
    const html = rowHtml(b, i);
    if (line.said === html) continue; // so a tap or the focus isn't lost while others are read
    const had = line.contains(document.activeElement);
    line.innerHTML = line.said = html;
    if (had) ($("[data-open]:not(:disabled)", line) || $("[data-x]", line))?.focus({ preventScroll: true });
  }
  review.paintChoices();
  const full = $("#rv-full", el);
  full.hidden = !b.full;
  full.textContent = b.full || "";
  const ready = toSave(b);
  const used = (list || []).reduce((a, r) => a + r.size, 0);
  $("#rv-size", el).textContent = `${ready.length ? `These are ${fmtSize(ready.reduce((a, i) => a + i.file.size, 0))}. ` : ""}${used ? fmtSize(used) : "Nothing"} used already, of about 1 GB.`;
  const left = b.items.filter((i) => i.state === "wait" || i.state === "read").length;
  const save = $("#rv-save", el);
  save.disabled = !!left || !ready.length;
  save.textContent = left ? `Reading ${b.items.length - left + 1} of ${b.items.length}…` : ready.length ? `Save ${recs(ready.length)}` : "Nothing to save";
}

/* The same fields as for one file. */
function itemSheet(b, i) {
  let url = "";
  const sheet = openSheet(
    `<h3 class="sheet-title">Before it's saved</h3>
     <div id="rc-hear"><audio controls preload="metadata"></audio><p class="muted small">${fmtTime(i.got.duration)} · ${fmtSize(i.file.size)}</p>${i.note ? `<p class="small">${i.note}</p>` : ""}</div>
     ${detailsHtml}
     <label class="field"><span>A name for you <span class="muted">(only you see it)</span></span><input id="rc-name" maxlength="80" autocomplete="off" value="${esc(i.name)}" /></label>
     ${choiceHtml}
     <button class="btn btn-primary btn-block" id="rc-save">Done</button>`,
    { label: "Before it's saved", onClose: () => URL.revokeObjectURL(url) },
  );
  const el = sheet.el;
  $("audio", el).onplay = closePlayer;
  evened(i.file.slice(0, i.file.size, i.got.type), i.got).then((b) => el.isConnected && ($("audio", el).src = url = URL.createObjectURL(b)), (e) => console.warn("volume", e));
  const ready = () => ($("#rc-save", el).disabled = !details.done());
  const details = mountDetails(el, i.song, ready);
  const choice = { on: i.on, bday: i.bday };
  mountChoices(el, () => [choice]);
  ready();
  $("#rc-save", el).onclick = () => {
    Object.assign(i, choice);
    i.song = details();
    i.name = $("#rc-name", el).value.trim();
    if (i.song.cover) i.note = "";
    sheet.close();
    paintReview();
  };
}

function cancelBatch() {
  const b = theBatch();
  if (!b || !b.run) return;
  b.run.cancelled = true;
  cancelUploads();
  paintUpload();
}

/** Uploads them in this order, the next one beginning while the last pieces of the one before are
    on their way. What didn't make it stays in the list. */
async function saveItems(items) {
  const b = theBatch();
  if (!b || b.run || !items.length) return;
  const run = (b.run = { items, saved: 0, cancelled: false });
  for (const i of items) i.part = 0;
  const leaving = (e) => e.preventDefault(); // also between two files
  addEventListener("beforeunload", leaving);
  const leftOut = b.items.filter((i) => twinOf(b, i)); // known already: nothing to come back to
  let failed = 0;
  let why = "";
  let halt = false;
  const done = []; // { id, item }, the ones that made it
  say("");
  paintUpload();
  box && $("#rc-up", box).scrollIntoView({ block: "center" });
  const save = async (i) => {
    i.state = "save";
    i.part = 0;
    paintUpload();
    try {
      const id = await saveRecording({ blob: i.file.slice(0, i.file.size, i.got.type), ...i.got, song: i.song, name: i.name, birthday: i.bday }, (part) => ((i.part = part), paintUpload()));
      done.push({ id, item: i });
      run.saved++;
      i.state = "saved";
      b.items = b.items.filter((x) => x !== i);
    } catch (e) {
      if (e.code === "cancelled") return void (i.state = "ok");
      console.warn("upload", e);
      failed++;
      i.state = "failed";
      if (isDenied(e) || !navigator.onLine) halt = true; // the others would only fail too
      why = isDenied(e) ? "Couldn't save. The new rules may not be published yet." : !navigator.onLine ? "The connection dropped." : e.name === "NotReadableError" || e.name === "NotFoundError" ? "This file can't be opened any more. Remove it and choose it again." : "The upload stopped.";
      i.why = why;
    }
    paintUpload();
  };
  const going = [];
  for (const i of items) {
    await roomForNext();
    if (run.cancelled || halt || theBatch() !== b) break;
    going.push(save(i));
  }
  await Promise.all(going);
  const { saved } = run;
  // Into the daily songs, all of them in one go. If that fails they're saved all the same, but off.
  const joining = done.filter((d) => comesUp(d.item)).map((d) => recKey(d.id));
  let joined = false;
  if (joining.length && theBatch() === b)
    try {
      await saveDaily((old) => withSwitches(old, Object.fromEntries(joining.map((k) => [k, true]))));
      joined = true;
    } catch (e) {
      console.warn("daily songs", e);
    }
  removeEventListener("beforeunload", leaving);
  b.run = null;
  if (theBatch() !== b) return paintUpload(); // signed out in the middle
  if (run.cancelled && items[0].alone) b.items = b.items.filter((i) => i !== items[0]);
  for (const i of items) i.alone = false;
  if (saved === items.length) b.items = b.items.filter((i) => !leftOut.includes(i));
  if (!b.items.length) batch = null;
  const one = items.length === 1;
  const bdays = done.filter((d) => d.item.bday).length;
  const how = // what the saved ones do from now on
    joining.length && !joined ? (saved === 1 ? "It's off for now." : joining.length === saved ? "They're off for now." : `${joining.length} of them are off for now.`)
    : joined ? (saved === 1 ? "It can come up by itself from tomorrow." : joining.length === saved ? "They can come up by themselves from tomorrow." : `${joining.length} of them can come up by themselves from tomorrow.`)
    : bdays && bdays === saved ? (saved === 1 ? "It's for her birthday." : "They're for her birthday.")
    : saved === 1 ? "It's off, so it won't come up by itself." : "They're off, so they won't come up by themselves.";
  if (joining.length && !joined) say(`${joining.length === 1 ? "Your new song is saved, but it couldn't be switched on. Switch it" : `Your ${joining.length} new songs are saved, but they couldn't be switched on. Switch them`} on in the list below.`);
  toast(
    run.cancelled ? (saved ? `Cancelled. ${recs(saved)} saved.` : "Cancelled. Nothing was kept.")
    : saved === items.length ? (one ? `Saved. ${how}` : `${recs(saved)} saved. ${how}`)
    : one || !saved ? `${why} Nothing was saved; try again from the list.`
    : `${saved} of ${items.length} saved. ${failed && saved + failed < items.length ? why + " " : ""}The rest are still in the list.`,
  );
  paintUpload();
  loadList();
}

/* ---------------- changing, deleting ---------------- */

/** Its next turn among the daily songs, or "". */
const turnOf = (r) => nextTurn(recKey(r.id));

/** What goes on without it, for the question before deleting. "" when nothing uses it. */
export function lossOf(r) {
  const used = usedBy(r);
  const letters = used.filter((u) => u.startsWith("the letter")).length;
  const days = used.length - letters;
  const turn = turnOf(r);
  return [
    used.length && `It's used in ${used.join(", ")}.`,
    letters && (letters > 1 ? "The letters stay, without the song." : "The letter stays, without the song."),
    days && (days > 1 ? "Those days go on without it." : "That day goes on without it."),
    turn && (turn === dayKey() ? "It's today's song: another one takes its place." : "It won't come up by itself any more."),
  ]
    .filter(Boolean)
    .join(" ");
}

function usedBy(r) {
  const today = dayKey();
  const out = [];
  for (const k of Object.keys(r.uses || {}).sort()) {
    const l = S.letters.find((x) => letterUse(x.id) === k);
    if (l) out.push(`the letter “${l.title}”`);
    else if (k.startsWith(dayUse("")) && k.slice(4) >= today) out.push(`the songs for ${fmtKey(k.slice(4))}`);
  }
  return out;
}

/** `by`: who added it, from the list ({ html, mount, closed }). */
export function editSheet(r, by) {
  const used = usedBy(r);
  const turn = turnOf(r);
  const sheet = openSheet(
    `<h3 class="sheet-title">Change this song</h3>
     ${songRow(recordingSong(r))}
     <p class="muted small">${fmtTime(r.duration)} · ${fmtSize(r.size)}${used.length ? ` · used in ${esc(used.join(", "))}` : turn ? "" : " · not used yet"}${r.level && r.level.no ? " · its volume can't be evened out" : ""}</p>
     <p class="muted small" data-turn>${esc(by.turn)}</p>
     ${detailsHtml}
     <label class="field"><span>A name for you <span class="muted">(only you see it)</span></span><input id="rc-name" maxlength="80" autocomplete="off" value="${esc(r.name)}" /></label>
     ${by.html}
     <div class="row-actions"><button class="btn btn-quiet" id="rc-del">Delete</button><button class="btn btn-primary" id="rc-save">Save</button></div>`,
    { label: "Your song", onClose: by.closed },
  );
  const el = sheet.el;
  by.mount(el);
  const ready = () => ($("#rc-save", el).disabled = !details.done());
  const details = mountDetails(el, r.song, ready);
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
  $("#rc-save", el).onclick = () => run(() => editRecording(r.id, { name: $("#rc-name", el).value.trim(), song: details() }), "Saved");
  $("#rc-del", el).onclick = async () => {
    const detail = [
      "This is a song you sang. Deleting it is for good; it can't be put back.",
      lossOf(r) || "Nothing uses it.",
      lastOn([recKey(r.id)]) && "Nothing else is on, so days without a pick have no song.",
      adderOf(recKey(r.id)) !== "M" && `${S.p.other} added this one. ${S.p.other} isn't told.`,
    ];
    if (!(await ask("Delete this song?", { yes: "Delete it", detail }))) return;
    closePlayer();
    run(() => deleteRecording(r.id), "Deleted");
  };
}

/* ---------------- choosing one ---------------- */

/** As a song: all of it, or (for letters) a part of it. Null when he changes his mind. */
export const useRecording = async (r, { parts = false } = {}) => (r ? (parts ? choosePart(r) : recordingSong(r)) : null);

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

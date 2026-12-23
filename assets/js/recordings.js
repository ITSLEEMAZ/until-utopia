/* Maz's recordings: where they live, when Nena can hear them, and loading one to play.
     recordings/{id}            what a player needs: song (title, artist, cover), duration, type, size, pieces, ready, availableAt
     recordings/{id}/pieces/{n} the audio itself, in order
     recordingNotes/{id}        only for Maz: name, wave, and `uses` (what it's attached to, and when each opens)
   The song is Maz's own words and picture. They live only here (a letter's body keeps the title and artist),
   never in settings or on an envelope.
   availableAt is the earliest of `uses`. Rules keep her out before it, and a locked one
   looks exactly like a missing one. The audio goes through Firestore Lite: plain requests,
   no local cache, so it never pushes letters out of the phone's saved copy. */
import { S, emit, onChange, readOpened } from "./state.js";
import { app, db, EMU, doc, collection, getDocs, runTransaction, serverTimestamp } from "./fb.js";
import { isDenied, store } from "./ui.js";
import { dayKey, midnightOf } from "./time.js";
import { okCover } from "./picture.js";

export const MAX_BYTES = 10 * 1024 * 1024;
const PIECE = 512 * 1024; // the document limit is 1 MiB
const WAVE = 160;

const later = (ms) => new Promise((r) => setTimeout(r, ms));
const inTime = (p, ms) => Promise.race([p, later(ms).then(() => Promise.reject(new Error("no answer")))]);
const problem = (code, message) => Object.assign(new Error(message), { code });

let liteTry = 0;
let litePromise = null;
function lite() {
  if (!litePromise) {
    const again = liteTry++ ? `?again=${liteTry}` : "";
    litePromise = import(`https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore-lite.js${again}`).then((m) => {
      const d = m.getFirestore(app);
      if (EMU) m.connectFirestoreEmulator(d, "127.0.0.1", 8080);
      return { m, d };
    });
    litePromise.catch(() => (litePromise = null));
  }
  return litePromise;
}

/* ---------------- what a recording is a recording of ---------------- */

const asSong = (id, { song }) => ({ title: song.title, artist: song.artist || "", cover: okCover(song.cover), rec: id });

/** What a letter keeps: enough to name it offline. The picture stays with the recording. */
export function forLetter(song) {
  if (!song.rec) return song;
  const { cover, id, ...rest } = song;
  return rest;
}

/** The song of a recording, or null when it's locked or gone (she can't tell which). Throws offline. */
async function loadSong(id, daily = false) {
  try {
    const snap = await readOpened(doc(db, "recordings", id));
    // Maz may read a locked one too. As a day's song it must be open, or the two would hear different songs.
    if (daily && snap.exists() && !(snap.data().availableAt && snap.data().availableAt.toMillis() <= Date.now())) return null;
    return snap.exists() && snap.data().ready ? asSong(id, snap.data()) : null;
  } catch (e) {
    if (isDenied(e)) return null;
    throw e;
  }
}

/** A letter's song as it is now: a changed title shows, a deleted recording is gone. */
export async function freshSong(song) {
  if (!song || !song.rec) return song || null;
  try {
    const now = await inTime(loadSong(song.rec), 5000);
    return now && { ...forLetter(song), ...now };
  } catch {
    return song; // no connection: what the letter remembers
  }
}

const known = new Map(); // id → song, or null
const asking = new Set();
/** Today's recording: a song, null (not there), or undefined while it's being asked for. */
export function recSong(id) {
  if (known.has(id)) return known.get(id);
  if (!asking.has(id)) askFor(id);
  return undefined;
}
async function askFor(id) {
  asking.add(id);
  const user = S.user;
  const settle = (song) => {
    if (S.user !== user || (known.has(id) && JSON.stringify(known.get(id)) === JSON.stringify(song))) return;
    known.set(id, song);
    emit("song");
  };
  const slow = setTimeout(() => settle(null), 5000);
  try {
    const song = await loadSong(id, true);
    settle(song);
    // Right after midnight a phone clock that runs fast asks too early: ask again.
    if (!song && Date.now() - midnightOf(dayKey()) < 15 * 6e4) setTimeout(() => S.user === user && !known.get(id) && askFor(id), 20000);
  } catch {
    settle(null);
  }
  clearTimeout(slow);
  asking.delete(id);
}
const askAgain = () => {
  let some = false;
  for (const [id, song] of known) if (!song) some = known.delete(id) || some;
  return some;
};
onChange((w) => (w === "settings" || w === "daily") && askAgain());
addEventListener("online", () => askAgain() && emit("song"));

/* ---------------- loading the audio ---------------- */

const files = new Map(); // id → { promise, part, heard:Set }, the last two

async function download(id, say) {
  const { m, d } = await inTime(lite(), 30000);
  const get = async (...path) => {
    for (let i = 0; ; i++) {
      try {
        return await inTime(m.getDoc(m.doc(d, "recordings", id, ...path)), 60000);
      } catch (e) {
        if (isDenied(e) || i >= 2 || !navigator.onLine) throw e;
        await later(800 * (i + 1));
      }
    }
  };
  const snap = await get();
  if (!snap.exists() || !snap.data().ready) throw problem("gone", "no recording");
  const { pieces, type, duration } = snap.data();
  const parts = [];
  for (let n = 0; n < pieces; n++) {
    const p = await get("pieces", String(n));
    if (!p.exists()) throw problem("gone", "no piece");
    parts.push(new Blob([p.data().data.toUint8Array()]));
    say((n + 1) / pieces);
  }
  const blob = new Blob(parts, { type });
  return { blob, type, duration, urls: [URL.createObjectURL(blob)] };
}
const drop = (f) => f.promise.then((a) => a.urls.forEach((u) => URL.revokeObjectURL(u)), () => {});

/** Loads one, or finds it still in memory. `say(0..1)` reports how far along it is. */
export function recAudio(id, say = () => {}) {
  let f = files.get(id);
  if (!f) {
    f = { part: 0, heard: new Set() };
    f.promise = download(id, (p) => {
      f.part = p;
      f.heard.forEach((fn) => fn(p));
    });
    f.promise.catch(() => files.get(id) === f && files.delete(id));
  }
  // Newest last; only two stay in memory.
  files.delete(id);
  files.set(id, f);
  for (const [old, o] of files) {
    if (files.size <= 2) break;
    files.delete(old);
    setTimeout(drop, 1000, o);
  }
  f.heard.add(say);
  say(f.part);
  return f.promise.finally(() => f.heard.delete(say));
}

/* Where each frame of an mp3 begins, and how long one lasts. */
function mp3Frames(b) {
  const RATES = [[0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
  const at = [];
  let each = 0;
  let early = 0; // encoders put a little silence first; players that know about it skip it
  let i = b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33 ? 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) : 0;
  while (i + 4 < b.length) {
    const v = (b[i + 1] >> 3) & 3; // 3 = MPEG 1, 2 = MPEG 2, 0 = MPEG 2.5
    const rate = RATES[v === 3 ? 0 : 1][b[i + 2] >> 4];
    const hz = [44100, 48000, 32000][(b[i + 2] >> 2) & 3] / (v === 3 ? 1 : v === 2 ? 2 : 4);
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0 || v === 1 || ((b[i + 1] >> 1) & 3) !== 1 || !rate || !hz) {
      i++;
      continue;
    }
    const samples = v === 3 ? 1152 : 576;
    const size = Math.floor((samples * rate * 125) / hz) + ((b[i + 2] >> 1) & 1);
    if (!at.length) {
      each = samples / hz;
      // The first frame can be an index ("Xing" or "Info") instead of sound.
      const head = String.fromCharCode(...b.subarray(i, i + 64));
      if (/Xing|Info/.test(head) && !early) {
        early = 1105 / hz;
        i += size;
        continue;
      }
    }
    at.push(i);
    i += size;
  }
  return { at, each, early };
}

/** What to play for all of it, or a part: { url, from, to } in seconds of that address.
    Jumping inside an mp3 is a guess (up to a second off), so a part of one starts at its own frame. */
export async function recClip(id, start = 0, end = 0, say) {
  const a = await recAudio(id, say);
  const to = end || a.duration;
  if (start > 0 && a.type === "audio/mpeg") {
    a.frames ||= mp3Frames(new Uint8Array(await a.blob.arrayBuffer()));
    const { at, each, early } = a.frames;
    // Two frames early: the first ones after a cut lean on what came before, and stay silent.
    const k = Math.max(0, Math.round((start + early) / each) - 2);
    const first = at[k];
    if (first !== undefined) {
      const url = URL.createObjectURL(a.blob.slice(first, at[Math.ceil((to + early) / each) + 8] ?? a.blob.size, a.type));
      a.urls.push(url);
      return { url, from: 0, to: to + early - k * each };
    }
  }
  return { url: a.urls[0], from: start, to };
}

/** Signing out: nothing stays in memory. */
export function forgetRecordings() {
  known.clear();
  asking.clear();
  files.forEach(drop);
  files.clear();
}

/* ================ from here on, only Maz ================ */

/* ---------------- what uses it, and so when it opens ---------------- */

export const letterUse = (id) => "letter_" + id;
export const dayUse = (day) => "day_" + day;
export const LIST_USE = "list"; // its turn among the daily songs

const NOW = serverTimestamp;
const isTime = (v) => !!(v && v.toMillis);

/** Inside a transaction, before its writes. null = there's no such recording. */
export async function readUses(tx, id) {
  const snap = await tx.get(doc(db, "recordingNotes", id));
  return snap.exists() ? snap.data().uses || {} : null;
}

/** Inside the same transaction as the letter or the date. `add` = { use: Timestamp | "now" }. */
export function writeUses(tx, id, uses, { add = {}, remove = [] } = {}) {
  const next = { ...uses };
  for (const k of remove) delete next[k];
  for (const [k, when] of Object.entries(add)) next[k] = when === "now" ? NOW() : when;
  const times = Object.values(next).filter(isTime).sort((a, b) => a.toMillis() - b.toMillis());
  const first = times[0] || null;
  const now = Object.values(add).includes("now");
  // "Now" is the server's now, unless it was open already.
  const at = now && !(first && first.toMillis() < Date.now() - 6e5) ? NOW() : first;
  tx.update(doc(db, "recordingNotes", id), { uses: next });
  tx.update(doc(db, "recordings", id), { availableAt: at });
}

/* ---------------- his list ---------------- */

/** Every finished recording, newest first. */
export async function listRecordings() {
  const [recs, notes] = await Promise.all([getDocs(collection(db, "recordings")), getDocs(collection(db, "recordingNotes"))]);
  const note = Object.fromEntries(notes.docs.map((d) => [d.id, d.data()]));
  const all = recs.docs.map((d) => ({ id: d.id, ...d.data(), ...(note[d.id] || { name: "", uses: {}, wave: [] }) }));
  sweep(all.filter((r) => !r.ready));
  return all.filter((r) => r.ready).sort((a, b) => (b.createdAt ? b.createdAt.toMillis() : 0) - (a.createdAt ? a.createdAt.toMillis() : 0));
}
export const recordingSong = (r) => asSong(r.id, r);

export async function editRecording(id, { name, song }) {
  await runTransaction(db, async (tx) => {
    tx.update(doc(db, "recordingNotes", id), { name });
    tx.update(doc(db, "recordings", id), { song });
  });
  known.delete(id);
  emit("song");
}

/** Inside a transaction, after its reads: a recording and everything of it. */
export function wipe(tx, id, pieces) {
  for (let n = 0; n < pieces; n++) tx.delete(doc(db, "recordings", id, "pieces", String(n)));
  tx.delete(doc(db, "recordings", id));
  tx.delete(doc(db, "recordingNotes", id));
}
/** Takes it out of the daily songs and the dates as well. */
export async function deleteRecording(id) {
  const { saveDaily } = await import("./dailysave.js");
  await saveDaily((d) => d, {
    drop: id,
    first: (tx) => tx.get(doc(db, "recordings", id)),
    last: (tx, rec) => wipe(tx, id, rec.exists() ? rec.data().pieces : 0),
  });
  known.delete(id);
  const f = files.get(id);
  files.delete(id);
  if (f) drop(f);
  emit("song");
}

/* ---------------- checking a file ---------------- */

const kindOf = (b) => {
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return "audio/mp4"; // "ftyp"
  if ((b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg"; // "ID3" or a frame
  return null;
};

async function decode(buf) {
  const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  // A low rate is enough for a wave and keeps a long file small in memory.
  for (const rate of [8000, 44100]) {
    let ctx;
    try {
      ctx = new Off(1, 1, rate);
    } catch {
      continue;
    }
    const done = new Promise((ok, no) => {
      const p = ctx.decodeAudioData(buf, ok, no);
      if (p && p.catch) p.catch(no);
    });
    return await inTime(done, 90000);
  }
  throw new Error("no decoder");
}

const playable = (url) =>
  new Promise((ok) => {
    const a = new Audio();
    a.preload = "metadata";
    const end = (v) => {
      clearTimeout(t);
      a.removeAttribute("src");
      ok(v);
    };
    // Some phones don't load anything before a tap: decoding is the real check.
    const t = setTimeout(() => end(true), 4000);
    a.onloadedmetadata = () => end(true);
    a.onerror = () => end(false);
    a.src = url;
  });

/** Reads a chosen file. Throws with a message he can act on.
    What comes back points at the file itself, so nothing big stays in memory. Free `url` when done. */
export async function checkFile(file) {
  if (file.size > MAX_BYTES) throw problem("big", `This file is too big (${fmtSize(file.size)}). The limit is ${fmtSize(MAX_BYTES)}.`);
  const cant = problem("type", "This file can't be played. Use an .m4a or .mp3 file.");
  if (!/\.(m4a|mp3)$/i.test(file.name)) throw cant;
  const buf = await file.arrayBuffer().catch(() => {
    throw problem("type", "This file can't be opened any more. Choose it again.");
  });
  const type = kindOf(new Uint8Array(buf, 0, Math.min(16, buf.byteLength)));
  if (!type) throw cant;
  const blob = file.slice(0, file.size, type);
  const url = URL.createObjectURL(blob);
  let sound;
  try {
    sound = await decode(buf); // empties buf
    if (!(await playable(url))) throw cant;
  } catch {
    URL.revokeObjectURL(url);
    throw cant;
  }
  if (sound.duration < 1) {
    URL.revokeObjectURL(url);
    throw problem("short", "This one is shorter than a second.");
  }
  const wave = new Array(WAVE).fill(0);
  for (let c = 0; c < sound.numberOfChannels; c++) {
    const s = sound.getChannelData(c);
    const step = s.length / WAVE;
    for (let i = 0; i < WAVE; i++) for (let k = Math.floor(i * step); k < (i + 1) * step && k < s.length; k++) wave[i] = Math.max(wave[i], Math.abs(s[k]));
  }
  const top = Math.max(...wave) || 1;
  return { blob, url, type, duration: Math.round(sound.duration * 100) / 100, wave: wave.map((v) => Math.round((v / top) * 100)) };
}

/* ---------------- uploading ---------------- */

export let upload = null; // { id, part, cancelled, settled } while one is on its way
/* Uploads this device began and hasn't finished. (It used to be one id, not a list.) */
const UNFINISHED = "rec-unfinished";
const unfinished = () => [store.get(UNFINISHED, [])].flat().filter(Boolean);
const began = (id) => store.set(UNFINISHED, [...unfinished(), id]);
const settled = (id) => store.set(UNFINISHED, unfinished().filter((x) => x !== id));
/* On their way or finished since this page opened: a list read a moment ago can still
   call them unfinished, so the clean-up never touches them. */
const mine = new Set();

const removeAll = async (id, pieces) => {
  const { m, d } = await inTime(lite(), 30000);
  const b = m.writeBatch(d);
  for (let n = 0; n < pieces; n++) b.delete(m.doc(d, "recordings", id, "pieces", String(n)));
  b.delete(m.doc(d, "recordings", id));
  b.delete(m.doc(d, "recordingNotes", id));
  await inTime(b.commit(), 30000);
};

/* While a page uploads, it holds a lock with the recording's name; closing the page lets go of it.
   So another tab can tell "still going" from "left behind". */
const LOCK = "b2b-upload-";
const hold = (id) => {
  let free = () => {};
  if (navigator.locks) navigator.locks.request(LOCK + id, () => new Promise((ok) => (free = ok))).catch(() => {});
  return () => free();
};

/* Left over from an upload that never finished: this device's own at once,
   anyone else's after an hour. Looks once more before deleting. */
async function sweep(list) {
  if (!list.length) return;
  let held = [];
  try {
    held = (await navigator.locks.query()).held.map((l) => l.name);
  } catch {}
  const own = unfinished();
  for (const r of list) {
    if (mine.has(r.id) || held.includes(LOCK + r.id)) continue;
    if (!own.includes(r.id) && r.createdAt && Date.now() - r.createdAt.toMillis() < 36e5) continue;
    runTransaction(db, async (tx) => {
      const now = await tx.get(doc(db, "recordings", r.id));
      if (!now.exists() || now.data().ready) return;
      for (let n = 0; n < now.data().pieces; n++) tx.delete(doc(db, "recordings", r.id, "pieces", String(n)));
      tx.delete(doc(db, "recordings", r.id));
      tx.delete(doc(db, "recordingNotes", r.id));
    }).then(() => settled(r.id), (e) => console.warn("sweep", e));
  }
}

/** Saves a checked file, one at a time. Nothing counts until every piece is there. */
export async function saveRecording({ blob, type, duration, wave, song, name }, say = () => {}) {
  if (upload) throw problem("busy", "Another one is still on its way.");
  const pieces = Math.ceil(blob.size / PIECE);
  const id = doc(collection(db, "recordings")).id;
  const user = S.user;
  let clean;
  const job = (upload = { id, part: 0, cancelled: false, settled: new Promise((ok) => (clean = ok)) });
  const leaving = (e) => e.preventDefault();
  addEventListener("beforeunload", leaving);
  const letGo = hold(id);
  mine.add(id);
  began(id);
  let tried = false;
  try {
    const { m, d } = await inTime(lite(), 30000);
    const step = async (write) => {
      for (let i = 0; ; i++) {
        if (job.cancelled || S.user !== user) throw problem("cancelled", "cancelled");
        try {
          tried = true;
          return await inTime(write(), 90000);
        } catch (e) {
          if (isDenied(e) || i >= 3) throw e;
          await later(1000 * 2 ** i);
        }
      }
    };
    await step(() => {
      const b = m.writeBatch(d);
      b.set(m.doc(d, "recordings", id), { song, duration, type, size: blob.size, pieces, ready: false, availableAt: null, createdAt: m.serverTimestamp() });
      b.set(m.doc(d, "recordingNotes", id), { name, uses: {}, wave });
      return b.commit();
    });
    for (let n = 0; n < pieces; n++) {
      const bytes = new Uint8Array(await blob.slice(n * PIECE, (n + 1) * PIECE).arrayBuffer());
      await step(() => m.setDoc(m.doc(d, "recordings", id, "pieces", String(n)), { data: m.Bytes.fromUint8Array(bytes) }));
      job.part = (n + 1) / pieces;
      say(job.part);
    }
    await step(() => m.updateDoc(m.doc(d, "recordings", id), { ready: true }));
    settled(id);
    letGo();
    clean();
    return id;
  } catch (e) {
    // Tried now; if there's no connection, the next look at the list does it.
    (tried ? removeAll(id, pieces) : Promise.resolve())
      .then(() => settled(id), () => {})
      .then(() => {
        mine.delete(id);
        letGo();
        clean();
      });
    throw e;
  } finally {
    removeEventListener("beforeunload", leaving);
    upload = null;
    last = Promise.all([last, job.settled]);
  }
}

export const cancelUpload = () => upload && (upload.cancelled = true);

let last = Promise.resolve(); // the clean-ups still going
let stops = 0;
/** Goes up when everything waiting has to stop (signing out). */
export const uploadStops = () => stops;
/** Before signing out: stops, and takes away what was half saved while it's still allowed to. */
export async function stopUploads() {
  stops++;
  const now = Promise.all([last, upload && upload.settled]);
  cancelUpload();
  await Promise.race([now, later(12000)]);
}

/* ---------------- words ---------------- */

export const fmtSize = (n) => (n >= 1e6 ? `${(n / 1048576).toFixed(n >= 1e8 ? 0 : 1).replace(/\.0$/, "")} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const fmtTime = (s) => {
  const t = Math.max(0, Math.floor(s + 0.05));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

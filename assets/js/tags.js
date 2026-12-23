/* The title, artist and cover a sound file carries inside it. Nothing else is read.
   A file can say anything about itself, so every length is checked against what's really
   there: a broken tag gives less, never an error. Loaded only when Maz adds a recording. */

const EMPTY = () => ({ title: "", artist: "", picture: null });
const MAX = 120; // what the fields take
const latin = (b) => String.fromCharCode(...b);
const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u24 = (b, i) => (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
const safe32 = (b, i) => ((b[i] & 127) << 21) | ((b[i + 1] & 127) << 14) | ((b[i + 2] & 127) << 7) | (b[i + 3] & 127);

/** One line, without marks that can't be seen, cut to length (never through the middle of an emoji). */
export function tidy(v, max = MAX) {
  const t = String(v)
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufffd]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length <= max ? t : t.slice(0, max).replace(/[\ud800-\udbff]$/, "").trim();
}

/** "a-song_take2.m4a" → "a song take2" */
export const nameToTitle = (file) => tidy(file.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "));

/* Old tags don't say which alphabet they're in. UTF-8 is certain when it fits. Several accented
   letters in a row are how Windows Arabic looks through Western eyes. */
function guess(b) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {}
  let run = 0;
  for (const c of b) if ((run = c >= 0xc0 ? run + 1 : 0) >= 3) return new TextDecoder("windows-1256").decode(b);
  return new TextDecoder("windows-1252").decode(b);
}
function utf16(b, big) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  return new TextDecoder(big ? "utf-16be" : "utf-16le").decode(b);
}
const byKind = (kind, b) => (kind === 0 ? guess(b) : kind === 1 ? utf16(b, false) : kind === 2 ? utf16(b, true) : kind === 3 ? new TextDecoder().decode(b) : "");

function picture(b) {
  const type =
    b[0] === 0xff && b[1] === 0xd8 ? "image/jpeg"
    : b[0] === 0x89 && b[1] === 0x50 ? "image/png"
    : b[0] === 0x47 && b[1] === 0x49 ? "image/gif"
    : b[0] === 0x42 && b[1] === 0x4d ? "image/bmp"
    : latin(b.subarray(8, 12)) === "WEBP" ? "image/webp"
    : "image/jpeg"; // whatever it is, reading it will tell
  return b.length ? new Blob([b], { type }) : null;
}

/* ---------------- m4a: boxes inside boxes ---------------- */

/** The boxes between two places: [{ name, from, to }]. Each step moves on by 8 or more. */
function boxes(b, from, to) {
  const out = [];
  for (let i = from; i + 8 <= to && out.length < 5000; ) {
    let size = u32(b, i);
    let head = 8;
    if (size === 1) {
      if (i + 16 > to) break;
      size = u32(b, i + 8) * 2 ** 32 + u32(b, i + 12);
      head = 16;
    } else if (size === 0) size = to - i;
    if (size < head) break;
    out.push({ name: latin(b.subarray(i + 4, i + 8)), from: i + head, to: Math.min(i + size, to) });
    i += size;
  }
  return out;
}

function fromMp4(b) {
  const found = EMPTY();
  const find = (list, name) => list.find((x) => x.name === name);
  const moov = find(boxes(b, 0, b.length), "moov");
  if (!moov) return found;
  const inMoov = boxes(b, moov.from, moov.to);
  const udta = find(inMoov, "udta");
  const meta = (udta && find(boxes(b, udta.from, udta.to), "meta")) || find(inMoov, "meta");
  if (!meta) return found;
  // Usually four bytes come before what's inside; QuickTime leaves them out.
  const ilst = find(boxes(b, meta.from + 4, meta.to), "ilst") || find(boxes(b, meta.from, meta.to), "ilst");
  if (!ilst) return found;
  for (const item of boxes(b, ilst.from, ilst.to)) {
    const key = { "\u00a9nam": "title", "\u00a9ART": "artist", covr: "picture" }[item.name];
    if (!key || found[key]) continue;
    const data = boxes(b, item.from, item.to).find((x) => x.name === "data" && x.to - x.from > 8);
    if (!data) continue;
    const kind = u32(b, data.from) & 0xffffff;
    const value = b.subarray(data.from + 8, data.to);
    if (key === "picture") found.picture = picture(value);
    else found[key] = tidy(kind === 2 ? utf16(value, true) : guess(value));
  }
  return found;
}

/* ---------------- mp3: ID3v2 at the front, ID3v1 at the end ---------------- */

/** Takes out the zeros that were put after every FF. */
function resync(b) {
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i];
    if (b[i] === 0xff && b[i + 1] === 0) i++;
  }
  return out.subarray(0, n);
}

const FRAMES = { TT2: "title", TP1: "artist", PIC: "picture", TIT2: "title", TPE1: "artist", APIC: "picture" };

function words(b, key) {
  const parts = byKind(b[0], b.subarray(1)).split("\0").map((x) => tidy(x)).filter(Boolean);
  return key === "title" ? parts[0] || "" : tidy(parts.join(", "));
}

function art(b, old) {
  const kind = b[0];
  let i = 1;
  if (old) {
    if (latin(b.subarray(1, 4)) === "-->") return null;
    i = 4;
  } else {
    const end = b.indexOf(0, 1);
    if (end < 0 || latin(b.subarray(1, Math.min(end, 40))) === "-->") return null; // only an address
    i = end + 1;
  }
  const front = b[i++] === 3;
  // Its description ends with one zero, or two in the wide alphabets.
  if (kind === 1 || kind === 2) {
    while (i + 1 < b.length && (b[i] || b[i + 1])) i += 2;
    i += 2;
  } else {
    while (i < b.length && b[i]) i++;
    i++;
  }
  return i < b.length ? { front, blob: picture(b.subarray(i)) } : null;
}

const isId = (b, i, n) => {
  for (let k = 0; k < n; k++) if (!((b[i + k] >= 65 && b[i + k] <= 90) || (b[i + k] >= 48 && b[i + k] <= 57))) return false;
  return true;
};

function fromId3v2(file) {
  const found = EMPTY();
  if (latin(file.subarray(0, 3)) !== "ID3" || file.length < 20) return found;
  const v = file[3];
  const flags = file[5];
  if (v < 2 || v > 4 || (v === 2 && flags & 0x40)) return found;
  let b = file.subarray(10, Math.min(10 + safe32(file, 6), file.length));
  if (flags & 0x80 && v < 4) b = resync(b);
  let i = 0;
  if (flags & 0x40 && v > 2) i = v === 3 ? 4 + u32(b, 0) : safe32(b, 0);
  const idLength = v === 2 ? 3 : 4;
  const head = v === 2 ? 6 : 10;
  let front = false;
  for (let n = 0; n < 5000 && i + head < b.length && isId(b, i, idLength); n++) {
    let size = v === 2 ? u24(b, i + 3) : v === 3 ? u32(b, i + 4) : safe32(b, i + 4);
    if (v === 4) {
      // Some programs write the old kind of number here: believe the one that leads to another frame.
      const plain = u32(b, i + 4);
      const leads = (s) => i + head + s === b.length || (i + head + s < b.length && (b[i + head + s] === 0 || (i + head + s + 4 <= b.length && isId(b, i + head + s, 4))));
      if (plain !== size && !leads(size) && leads(plain)) size = plain;
    }
    const f = v === 2 ? 0 : b[i + 9];
    const key = FRAMES[latin(b.subarray(i, i + idLength))];
    const start = i + head;
    i = start + size;
    if (!key || size < 2) continue;
    if (v === 3 ? f & 0xc0 : f & 0x0c) continue; // squeezed or locked
    let body = b.subarray(start, Math.min(i, b.length));
    if (v === 3 ? f & 0x20 : f & 0x40) body = body.subarray(1);
    if (v === 4 && f & 1) body = body.subarray(4);
    if (v === 4 && (f & 2 || flags & 0x80)) body = resync(body);
    if (body.length < 2) continue;
    if (key !== "picture") found[key] ||= words(body, key);
    else if (!front) {
      const got = art(body, v === 2);
      if (got && got.blob && (got.front || !found.picture)) [found.picture, front] = [got.blob, got.front];
    }
  }
  return found;
}

function fromId3v1(b) {
  const at = b.length - 128;
  if (at < 0 || latin(b.subarray(at, at + 3)) !== "TAG") return EMPTY();
  const read = (i) => {
    const part = b.subarray(at + i, at + i + 30);
    const end = part.indexOf(0);
    return tidy(guess(end < 0 ? part : part.subarray(0, end)));
  };
  return { title: read(3), artist: read(33), picture: null };
}

/** { title, artist, picture } of a sound file; empty where it says nothing. Never throws. */
export async function readTags(file) {
  try {
    const b = new Uint8Array(await file.arrayBuffer());
    if (latin(b.subarray(4, 8)) === "ftyp") return fromMp4(b);
    const [two, one] = [fromId3v2(b), fromId3v1(b)];
    return { title: two.title || one.title, artist: two.artist || one.artist, picture: two.picture };
  } catch (e) {
    console.warn("tags", e);
    return EMPTY();
  }
}

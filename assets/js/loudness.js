/* How loud a song is, and making it louder or softer without encoding it again.
   Every small stretch of an mp3 or AAC file carries one number, its "global gain"; one more or less
   is 1.505 dB. Changing all of them by the same amount changes only the volume: same size, same
   length, same places to jump to, and the same amount back undoes it. (mp3gain and aacgain do this.)
   Not the volume of the player: iPhones don't let a page set that. */

const STEP = 20 * Math.log10(2 ** 0.25); // dB
const TARGET = -16; // LUFS as both ears hear it. Spotify aims at -14
const TOP = -2; // dB: no peak above it. A little is left for what lies between two samples
const MOST_UP = 4; // steps, about 6 dB: more would bring up the noise

/** What those steps make of it. */
export const after = ({ lufs }, steps) => lufs + steps * STEP;

const cant = (why) => Object.assign(new Error(why), { code: "volume" });
let last = 0;
/* Lets the page breathe during long work. */
const breathe = async () => {
  if (performance.now() - last < 40) return;
  await new Promise((r) => setTimeout(r));
  last = performance.now();
};

/* ---------------- how loud (ITU-R BS.1770, as Spotify measures) ---------------- */

/** { lufs, peak } of decoded sound, in dB. */
export async function loudness(sound) {
  const sr = sound.sampleRate;
  const chans = sound.numberOfChannels;
  // Two filters: a lift for the high notes, and less of the very low ones.
  const k1 = Math.tan((Math.PI * 1681.974450955533) / sr);
  const vh = 10 ** (3.999843853973347 / 20);
  const vb = vh ** 0.4996667741545416;
  const q1 = 0.7071752369554196;
  const a0 = 1 + k1 / q1 + k1 * k1;
  const [b0, b1, b2, a1, a2] = [(vh + (vb * k1) / q1 + k1 * k1) / a0, (2 * (k1 * k1 - vh)) / a0, (vh - (vb * k1) / q1 + k1 * k1) / a0, (2 * (k1 * k1 - 1)) / a0, (1 - k1 / q1 + k1 * k1) / a0];
  const k2 = Math.tan((Math.PI * 38.13547087602444) / sr);
  const q2 = 0.5003270373238773;
  const c0 = 1 + k2 / q2 + k2 * k2;
  const [c1, c2] = [(2 * (k2 * k2 - 1)) / c0, (1 - k2 / q2 + k2 * k2) / c0];
  const hop = Math.round(sr / 10);
  const tenths = new Float64Array(Math.floor(sound.length / hop));
  let peak = 0;
  for (let c = 0; c < chans; c++) {
    const s = sound.getChannelData(c);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
    for (let t = 0, i = 0; i < s.length; t++) {
      let sum = 0;
      for (const end = Math.min(i + hop, s.length); i < end; i++) {
        const x = s[i];
        if (x > peak) peak = x;
        else if (-x > peak) peak = -x;
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        const z = y - 2 * y1 + y2 - c1 * z1 - c2 * z2;
        x2 = x1, x1 = x, y2 = y1, y1 = y, z2 = z1, z1 = z;
        sum += z * z;
      }
      // One channel comes out of both sides, so it counts twice.
      if (t < tenths.length) tenths[t] += (sum / hop) * (chans === 1 ? 2 : 1);
      if (t % 100 === 99) await breathe();
    }
  }
  const blocks = [];
  for (let t = 0; t + 4 <= tenths.length; t++) blocks.push((tenths[t] + tenths[t + 1] + tenths[t + 2] + tenths[t + 3]) / 4);
  const db = (v) => -0.691 + 10 * Math.log10(v);
  const mean = (list) => list.reduce((a, v) => a + v, 0) / list.length;
  const heard = blocks.filter((v) => db(v) > -70);
  const loud = heard.length ? heard.filter((v) => db(v) > db(mean(heard)) - 10) : [];
  return { lufs: loud.length ? db(mean(loud)) : -Infinity, peak: 20 * Math.log10(peak) };
}

/** How many steps bring it to the same loudness as the others. Up only while the peaks allow it;
    down as well when they're over the top already, but no further than that needs. */
export function stepsFor({ lufs, peak }) {
  if (!Number.isFinite(lufs)) return 0;
  const want = Math.min(Math.round((TARGET - lufs) / STEP), MOST_UP);
  return Math.min(want, peak > 0 ? -Math.ceil(peak / STEP) : Math.max(0, Math.floor((TOP - peak) / STEP))) || 0;
}

/* ---------------- where the numbers are ---------------- */

/** Every gain in the file: { at: its bit, down, up: how far it may go, sums: mp3 frames with a checksum }.
    Throws when it isn't sure of every single frame. */
export async function findGains(b, type) {
  const found = { at: [], down: [], up: [], sums: [] };
  await (type === "audio/mpeg" ? inMp3 : inMp4)(b, (at, low, high) => (found.at.push(at), found.down.push(low), found.up.push(255 - high)), found.sums);
  if (!found.at.length) throw cant("no gains");
  return { at: Uint32Array.from(found.at), down: Uint8Array.from(found.down), up: Uint8Array.from(found.up), sums: found.sums };
}

/** Changes `b` itself. Where there isn't that much room (almost silence), as far as it goes. */
export function shiftGains(b, gains, steps) {
  gains.at.forEach((at, i) => {
    const by = steps < 0 ? -Math.min(-steps, gains.down[i]) : Math.min(steps, gains.up[i]);
    const k = at >> 3;
    const off = 8 - (at & 7);
    const two = (b[k] << 8) | b[k + 1];
    const next = (two & ~(255 << off)) | ((((two >> off) & 255) + by) << off);
    b[k] = next >> 8;
    if (off < 8) b[k + 1] = next & 255;
  });
  for (const [at, length] of gains.sums) {
    let crc = 0xffff;
    for (let i = at + 2; i < at + 6 + length; i++) {
      if (i === at + 4) i += 2; // the checksum itself
      for (let bit = 7; bit >= 0; bit--) crc = ((crc << 1) ^ (((crc >> 15) ^ (b[i] >> bit)) & 1 ? 0x8005 : 0)) & 0xffff;
    }
    b[at + 4] = crc >> 8;
    b[at + 5] = crc & 255;
  }
  return b;
}

const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));
const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

async function inMp3(b, gain, sums) {
  const RATES = [[0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
  const bits = (at, n) => {
    let v = 0;
    for (; n--; at++) v = (v << 1) | ((b[at >> 3] >> (7 - (at & 7))) & 1);
    return v;
  };
  const frame = (i) => {
    if (b[i] !== 0xff || (b[i + 1] & 0xe6) !== 0xe2) return null; // layer 3 only
    const v = (b[i + 1] >> 3) & 3;
    const rate = (RATES[v === 3 ? 0 : 1][b[i + 2] >> 4] || 0) * 1000;
    const hz = [44100, 48000, 32000][(b[i + 2] >> 2) & 3] / (v === 3 ? 1 : v === 2 ? 2 : 4);
    if (v === 1 || !rate || !hz) return null;
    return { v, hz, mono: b[i + 3] >> 6 === 3, sum: !(b[i + 1] & 1), size: Math.floor(((v === 3 ? 144 : 72) * rate) / hz) + ((b[i + 2] >> 1) & 1) };
  };
  let i = ascii(b, 0, 3) === "ID3" ? 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) + (b[5] & 16 ? 10 : 0) : 0;
  let end = b.length;
  if (ascii(b, end - 128, 3) === "TAG") end -= 128;
  const from = i;
  let known = 0;
  let kind = null;
  for (let n = 0; i + 4 <= end; n++) {
    const f = frame(i);
    const next = f && (i + f.size >= end ? (i + f.size === end ? f : null) : frame(i + f.size));
    // Believed when it's like the others, and leads to one like it or was led to.
    if (!f || (kind && (f.v !== kind.v || f.hz !== kind.hz)) || (!next && !(kind && kind.to === i && i + f.size <= end))) {
      i++;
      continue;
    }
    const side = f.v === 3 ? (f.mono ? 17 : 32) : f.mono ? 9 : 17;
    const start = i + 4 + (f.sum ? 2 : 0);
    const isIndex = !kind && (/Xing|Info/.test(ascii(b, start + side, 4)) || ascii(b, i + 36, 4) === "VBRI");
    if (!isIndex) {
      const ch = f.mono ? 1 : 2;
      let at = start * 8 + (f.v === 3 ? (f.mono ? 18 : 20) : f.mono ? 9 : 10);
      for (let g = 0; g < (f.v === 3 ? 2 : 1) * ch; g++, at += f.v === 3 ? 59 : 63) {
        const now = bits(at + 21, 8);
        if (bits(at, 12)) gain(at + 21, now, now); // the others are silent
      }
      if (f.sum) sums.push([i, side]);
    }
    i += f.size;
    known += f.size;
    kind = { ...f, to: i };
    if (n % 500 === 499) await breathe();
  }
  if (known < (end - from) * 0.98 - 5000) throw cant("not all of this mp3 is understood");
}

function box(b, from, to, name) {
  for (const x of boxes(b, from, to)) if (x.name === name) return x;
  throw cant("no " + name);
}
function boxes(b, from, to) {
  const out = [];
  for (let i = from; i + 8 <= to; ) {
    let size = u32(b, i);
    let head = 8;
    if (size === 1) (size = u32(b, i + 8) * 2 ** 32 + u32(b, i + 12)), (head = 16);
    else if (!size) size = to - i;
    if (size < head) break;
    out.push({ name: ascii(b, i + 4, 4), from: i + head, to: Math.min(i + size, to) });
    i += size;
  }
  return out;
}

async function inMp4(b, gain) {
  const moov = box(b, 0, b.length, "moov");
  const tracks = boxes(b, moov.from, moov.to)
    .filter((x) => x.name === "trak")
    .map((t) => box(b, t.from, t.to, "mdia"))
    .filter((m) => ascii(b, box(b, m.from, m.to, "hdlr").from + 8, 4) === "soun");
  if (tracks.length !== 1) throw cant("not one sound track");
  const minf = box(b, tracks[0].from, tracks[0].to, "minf");
  const stbl = box(b, minf.from, minf.to, "stbl");
  const table = (name) => box(b, stbl.from, stbl.to, name).from;
  // What kind of AAC: only the plain one. The "HE" kinds rebuild the high notes from numbers of their own.
  const stsd = table("stsd");
  if (u32(b, stsd + 4) !== 1 || ascii(b, stsd + 12, 4) !== "mp4a") throw cant("not AAC");
  let e = stsd + 16;
  const stop = stsd + 8 + u32(b, stsd + 8);
  while (e < stop && ascii(b, e, 4) !== "esds") e++;
  e += 8;
  const length = () => {
    let n = 0;
    for (let k = 0; k < 4; k++) {
      n = n * 128 + (b[e] & 127);
      if (!(b[e++] & 128)) break;
    }
    return n;
  };
  if (e >= stop || b[e++] !== 3) throw cant("no AAC details");
  length();
  const flags = b[e + 2];
  e += 3 + (flags & 128 ? 2 : 0) + (flags & 32 ? 2 : 0);
  if (flags & 64) throw cant("no AAC details");
  if (b[e++] !== 4) throw cant("no AAC details");
  length();
  if (b[e] !== 0x40) throw cant("not AAC");
  e += 13;
  if (b[e++] !== 5) throw cant("no AAC details");
  const size = length();
  const about = (b[e] << 8) | b[e + 1];
  const rate = (about >> 7) & 15;
  const chans = (about >> 3) & 15;
  if (about >> 11 !== 2 || rate > 11 || chans < 1 || chans > 2 || about & 6) throw cant("another kind of AAC");
  if (size >= 5 && ((b[e + 2] << 3) | (b[e + 3] >> 5)) === 0x2b7 && b[e + 4] & 128) throw cant("HE-AAC");

  // Where each frame is.
  const stsz = table("stsz");
  const all = u32(b, stsz + 4);
  const count = u32(b, stsz + 8);
  const stsc = table("stsc");
  const wide = boxes(b, stbl.from, stbl.to).some((x) => x.name === "co64");
  const stco = table(wide ? "co64" : "stco");
  const read = reader(b, rate, gain);
  let n = 0;
  const runs = u32(b, stsc + 4);
  for (let r = 0, chunk = 1; chunk <= u32(b, stco + 4) && n < count; chunk++) {
    while (r + 1 < runs && u32(b, stsc + 8 + (r + 1) * 12) <= chunk) r++;
    let at = wide ? u32(b, stco + 8 * chunk) * 2 ** 32 + u32(b, stco + 8 * chunk + 4) : u32(b, stco + 4 + 4 * chunk);
    for (let k = u32(b, stsc + 12 + r * 12); k-- && n < count; n++) {
      const long = all || u32(b, stsz + 12 + 4 * n);
      if (at + long > b.length) throw cant("cut off");
      read(at, at + long);
      at += long;
    }
    await breathe();
  }
  if (n !== count || !n) throw cant("frames are missing");
}

/* The AAC standard's own code tables (ISO/IEC 14496-3), in the order of the codes, so their lengths
   are all that's needed. SCALE: length and value. BOOKS: (length - 1) * 6 + what follows it
   (0 to 2 signs; or up to 4 in the third and fourth; in the last, 3 to 5 also have long numbers). */
const SCALE = "11o31n41p41m41q51l51r61k61s61j61t71u71i71v81h81w81g81x81f91y91e91d91za20a1ca21a1ba22a1ab24b23b25b26b19b17c18c27c16c15c28c14d29d13d2ad12d2be11e0ze2de0xe10e0ye2ce0wf2ff2hf0uf0vg2eg0tg0qg0rg0sg0og2gh0ph0mh0ni2ii0li0ji03i01i02i00j2qj2rj2sj2tj2uj39j2pj2jj2kj2lj2mj2nj2oj2wj33j34j35j36j37j38j32j2xj2yj2zj30j31j3aj06j08j09j0aj05j2vj3cj3bj04j07j0fj0gj0ij0kj0hj0bj0cj0ej0d";
const BOOKS = [
  " 88888888DDDDDDDDDDDDDDDDDDDDDDDDPPPPPPPPPPPPPPPPPPPPPPPPVVVVVVVV\\\\\\\\\\\\\\\\\\\\\\\\\\\\\\\\",
  ",28888888>>>>>>>>>>>>>>>>>>>>>>>>DDDDDDDDDDDDDDDJJJJJJJJJJJJJJJJJJJPPPPPPPPPPPPPP",
  " 3333::@@@A@AHGGKKLLMRSRSSQRRQRRTSSTYXYXZZYYXYYYXXY^`__``^_eeeeeffffjjkqrqxxxwv}}",
  "6555534244::9:99HHHHGGGGGMMMMMMMLLLLLLLLLLLLKKQQTTTTTTYYYYYYYYYZYYYZ``^^^^^^`__ee",
  " 22228888DDDDJJJJJJJJJJJJPPPPPPPPPPPPVVVVVVVVVVVV\\\\\\\\\\\\\\\\\\\\\\\\\\\\\\\\\\\\bbbbbbbbbbhhhh",
  "222222222>>>>>>>>>>>>>>>>DDDDDDDDDDDDDJJJJJJJJPPPPPPPPPPPPPPPPPPPPPPPVVVVVVVV\\\\\\\\",
  " --4@@??FFFEELLLLLLLLKKRRRQRQRRRRRRRRXWWXXXXXXXXXXXX]]^^^^^^dddd",
  ".43434899::::@@@@@??@@@FFFFFFFEFEFFFFLLLKLKLLLLLLLLLRRQRQRRRXWWX",
  " --4@@??FFFKKLLLLLLRRQQRRRRRRRWXWXXXXXXXXWXXXXXXXX]^^^]^^^^]^^^^]]^^^^^^^^^^^^^]^ddcddddddddddddddddddddcddcdddddddcdddjjjjjjjjjjjjijjijjjjijjjjjjjjjjjppppppppppppppvvvv",
  "444:99:::::??@@@@>@@??@@@FFFFFFFFFEFEFFFFFLLLLLLLKLKLLLLLLLLLLLLLLLRRRQRRRRRQRRRRRRRRRRRRRRRRRQRQRXXXXXXWXXXXXXWXXXXXXXXXXXXXXXXXWXWXWXXXXX^^^^^^^^^^]^]^^^]^^^]^dddddcdd",
  "24=99:::@@@?@?@FFFFFFEEFFFFFFFFLLLLLLLNNNNNLNKLKNLNNNNLLLLLNNLLNNNLLNLNNNLNLLNNLLLKNNLLLLKRTTRRTRTRRRRRRRTRRQRRRRRRQRRRRRRRRRRRRRRQRRRRRRRRRRRSRRXXXXYXWXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXWXXXXXXXXXXXXXXXXXXWXXXXXXXXXXXXXXXXXXXXXXXXXXXWWXXXXXXXXX^^^^^^^^^^^^^^^^^]^^]^]^^^]^^^^^]]^^^^]^^]^ccdccd",
];
const LONG = ["11111111111111222223333344679bggggggggggg", "11111111111111222233344456679aaaaaaaaaaaaaaaaaa", "111111111122222223333445566778888888888888888888o", "111111111122222223333445566778888888888888888888888", "1111111111122222222223333444556677899abcddggggg", "222222222223333333334444555667789aabcdefggg", "33333333333334444444555566677899abcdefgk"];
const SHORT = ["111111222479", "11111222333444", "111111122233445", "111111112233455", "111111122223455"];
const BANDS = (rate) => [LONG[+"001223445556"[rate]], SHORT[+"000111223334"[rate]]].map((s) => [...s].reduce((a, c) => [...a, a.at(-1) + parseInt(c, 36) * 4], [0]));

let looked = null;
function lookups() {
  const table = (bits, list) => {
    const t = new Uint8Array(2 ** bits);
    let at = 0;
    for (const [long, v] of list) t.fill(v, at, (at += 2 ** (bits - long)));
    return { t, bits };
  };
  const scale = SCALE.match(/.../g).map((s) => [parseInt(s[0], 36), parseInt(s.slice(1), 36)]);
  const long = new Uint8Array(121);
  scale.forEach(([l, v]) => (long[v] = l));
  return {
    scale: table(19, scale),
    long,
    books: BOOKS.map((s) => {
      const list = [...s].map((c) => c.charCodeAt(0) - 32).map((v) => [Math.floor(v / 6) + 1, v]);
      return table(Math.max(...list.map((x) => x[0])), list);
    }),
  };
}

/** Reads one AAC frame from its first bit to its last, only to find the gains in it. */
function reader(b, rate, gain) {
  const { scale, long: scaleLong, books } = (looked ||= lookups());
  const [LONG_BANDS, SHORT_BANDS] = BANDS(rate);
  let p = 0;
  let stop = 0;
  const peek = (n) => {
    const k = p >> 3;
    return (((b[k] << 24) | (b[k + 1] << 16) | (b[k + 2] << 8) | b[k + 3]) << (p & 7)) >>> (32 - n); // up to 25 bits
  };
  const take = (n) => {
    const v = peek(n);
    p += n;
    return v;
  };
  const step = () => {
    const v = scale.t[peek(19)];
    p += scaleLong[v];
    return v - 60;
  };
  const windows = () => {
    if (take(1)) throw cant("odd frame");
    const short = take(2) === 2;
    take(1);
    const bands = take(short ? 4 : 6);
    const groups = [1];
    if (short) for (let i = 6, g = take(7); i >= 0; i--) (g >> i) & 1 ? groups[groups.length - 1]++ : groups.push(1);
    else if (take(1)) throw cant("another kind of AAC");
    if (bands >= (short ? SHORT_BANDS : LONG_BANDS).length) throw cant("odd frame");
    return { short, bands, groups, edges: short ? SHORT_BANDS : LONG_BANDS };
  };
  const channel = (shared) => {
    const place = p;
    const first = take(8);
    const w = shared || windows();
    const { short, bands, groups, edges } = w;
    const size = short ? 3 : 5;
    const parts = []; // book, from band, to band, group
    for (let g = 0; g < groups.length; g++)
      for (let k = 0; k < bands; ) {
        const book = take(4);
        let n = 0;
        for (let v = 2 ** size - 1; v === 2 ** size - 1; n += v) {
          v = take(size);
          if (p > stop) throw cant("odd frame");
        }
        if (book === 12 || !n || k + n > bands) throw cant("odd frame");
        parts.push([book, k, (k += n), g]);
      }
    let now = first;
    let low = first;
    let high = first;
    let noise = false;
    let sounds = false;
    for (const [book, from, to] of parts) {
      if (!book) continue;
      sounds = true;
      for (let k = from; k < to; k++) {
        if (book === 13 && !noise) (noise = true), take(9);
        else if (book > 12) step();
        else {
          now += step();
          if (now < low) low = now;
          if (now > high) high = now;
        }
      }
    }
    if (low < 0 || high > 255) throw cant("odd frame");
    if (take(1)) {
      if (short) throw cant("odd frame");
      const n = take(2) + 1;
      p += 6 + 9 * n;
    }
    if (take(1))
      for (let i = 0; i < (short ? 8 : 1); i++) {
        const filters = take(short ? 1 : 2);
        const fine = filters && take(1);
        for (let f = 0; f < filters; f++) {
          take(short ? 4 : 6);
          const order = take(short ? 3 : 5);
          if (order) take(1), (p += 1 + order * (3 + fine - peek(1)));
        }
      }
    if (take(1)) throw cant("another kind of AAC");
    for (const [book, from, to, g] of parts) {
      if (!book || book > 11) continue;
      const { t, bits } = books[book - 1];
      for (let n = ((edges[to] - edges[from]) * groups[g]) / (book < 5 ? 4 : 2); n > 0; n--) {
        const v = t[peek(bits)];
        const after = v % 6;
        p += (v - after) / 6 + 1;
        if (book < 11 || after < 3) p += after;
        else {
          p += after === 3 ? 1 : 2;
          for (let k = after === 5 ? 2 : 1; k--; ) {
            let more = 4;
            while (take(1)) if (++more > 12) throw cant("odd frame");
            p += more;
          }
        }
        if (p > stop) throw cant("odd frame");
      }
    }
    if (sounds) gain(place, low, high);
    return w;
  };
  return (from, to) => {
    p = from * 8;
    stop = to * 8;
    for (;;) {
      if (p + 3 > stop) throw cant("odd frame");
      const kind = take(3);
      if (kind === 7) break;
      if (kind === 0 || kind === 3) take(4), channel();
      else if (kind === 1) {
        take(4);
        const w = take(1) ? windows() : null;
        if (w) {
          const mid = take(2);
          if (mid === 3) throw cant("odd frame");
          if (mid === 1) p += w.bands * w.groups.length;
        }
        channel(w);
        channel(w);
      } else if (kind === 4) {
        take(4);
        const even = take(1);
        let n = take(8);
        if (n === 255) n += take(8);
        if (even) p = Math.ceil(p / 8) * 8;
        p += n * 8;
      } else if (kind === 6) {
        let n = take(4);
        if (n === 15) n += take(8) - 1;
        if (n && peek(4) >= 13) throw cant("HE-AAC");
        p += n * 8;
      } else throw cant("another kind of AAC");
      if (p > stop) throw cant("odd frame");
    }
    if (p > stop) throw cant("odd frame");
  };
}

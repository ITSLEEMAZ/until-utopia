/* "Keep a copy": everything this person may open today, in one zip that needs no internet.
     Until Utopia.html   a page to read, by double-clicking (no scripts in it)
     data.json           the same things, plain
     songs/              his songs, as the files he added
     side-a/             last year's record, as it was made
   It asks for nothing that's still sealed, and says of it only what the site shows anyway. The page
   and the data are made from one list, `data`, so what isn't in there can't be in either.
   In hers there's nothing about: who sang a song (the site never says it), songs she hasn't been able to hear, removed songs,
   marks for her birthday, coming lines, or songs set for a coming day. */
import { S, toDate, readOpened, birthdayAt, birthdayOpen, launchAt } from "./state.js";
import { $, esc, openSheet, isDenied, toast } from "./ui.js";
import { db, doc, collection, getDoc, getDocs, query, where, orderBy, documentId } from "./fb.js";
import { dayKey, addDays, monthKey, nextMonthKey, nextMonthStart, fmtLong, fmtMonth, midnightOf } from "./time.js";
import { SIDE_C_START } from "./config.js";
import { SEALS, stampColor } from "./seals.js";
import { plainName, avatarOf } from "./names.js";
import { herPicks } from "./picks.js";
import { ideaHtml } from "./suggestions.js";
import { setSongsOn } from "./daily.js";
import { idsByDay } from "./opened.js";
import { ourSongs } from "./songs.js";
import { whysOf } from "./whys.js";
import { hintDays } from "./teaser.js";
import { starSpots, joinedDays } from "./sky.js";
import { letterHtml, goodLines } from "./underline.js";
import { listRecordings, songDoc, songFile, fmtSize, fmtTime } from "./recordings.js";
import { theirs, mine as myShapes, hung } from "./shapes.js";
import { linesHtml } from "./ink.js";
import { SHAPES } from "./config.js";
import { sideAPage, sideAPictures, sideAHtml } from "./sidea.js";
import { isIOS } from "./device.js";

const STOPPED = "stopped";
const day = (t) => (toDate(t) ? fmtLong(toDate(t)) : "");
const iso = (t) => (toDate(t) ? toDate(t).toISOString() : null);
const spotify = (id) => (/^[A-Za-z0-9]{22}$/.test(id || "") ? `https://open.spotify.com/track/${id}` : "");

/* ---------------- reading ---------------- */

/** Everything but the sound: { data, songs (his, to add or not), lost, reads }. */
export async function gather({ say = () => {}, stopped = () => false } = {}) {
  const { isMaz, mazUid, nenaUid, uid, otherUid } = S.p;
  const user = S.user;
  const name = plainName;
  const today = dayKey();
  const lost = []; // [kind, name]: what couldn't be read
  let reads = 0;
  let silent = 0; // no answer, this many times in a row: the connection is gone
  const check = () => {
    if (stopped() || S.user !== user) throw new Error(STOPPED);
  };

  /** One read. A refusal is an answer ("not yet", or "nothing there"); no answer is a loss. */
  const read = async (kind, what, ask, { refused = "none" } = {}) => {
    check();
    try {
      const got = await Promise.race([ask(), new Promise((_, no) => setTimeout(() => no(new Error("no answer")), 25000))]);
      silent = 0;
      if (got && "docs" in got) {
        reads += Math.max(1, got.docs.length); // an empty list costs one too
        return got.docs.map((d) => ({ id: d.id, ...d.data() }));
      }
      reads++;
      return got && got.exists ? (got.exists() ? got.data() : null) : got;
    } catch (e) {
      check();
      if (isDenied(e)) reads++, (silent = 0);
      else if (++silent >= 12) throw e;
      if (!isDenied(e) || refused === "lost") {
        console.warn("copy", kind, e);
        lost.push([kind, what]);
      }
      return null;
    }
  };
  /** A few at a time, in order. */
  const each = async (list, title, work) => {
    const out = [];
    for (let i = 0; i < list.length; i += 12) {
      say(list.length > 12 ? `${title}: ${i} of ${list.length}` : title);
      out.push(...(await Promise.all(list.slice(i, i + 12).map(work))));
      check();
    }
    return out;
  };

  const data = { made: iso(new Date()), for: name(uid), people: [mazUid, nenaUid].map((u) => ({ name: name(u), picture: avatarOf(u) })) };
  const recs = new Map(); // his songs that may be in here: id → what's known of it
  const wanted = new Set();

  /* letters: what arrived unopened stays an envelope, and isn't asked for */
  if (!S.lettersLoaded) lost.push(["letters", ""]);
  const letters = [...S.letters].sort((a, b) => (toDate(a.createdAt) || 0) - (toDate(b.createdAt) || 0));
  data.letters = await each(letters, "Letters", async (l) => {
    const mine = l.from === uid;
    const seal = SEALS[l.sealDesign] || SEALS[l.sealKind] || SEALS.now;
    const opens = toDate(l.opensAt);
    const about = l.condition === "date" ? `${Date.now() < opens ? "opens" : "opened from"} ${fmtLong(opens)}` : l.condition === "when" ? `open when ${l.whenText || "you need it"}` : "";
    const base = { from: name(l.from), to: name(l.to), title: l.title || "a letter", seal: { name: seal.name, glyph: seal.glyph, color: seal.fill } };
    if (!mine && !l.openedAt)
      return { ...base, sealed: l.condition === "date" ? (Date.now() < opens ? `sealed until ${fmtLong(opens)}` : "ready to open") : l.condition === "when" ? `sealed, ${about}` : "not opened yet" };
    const body = await read("letters", l.title || "a letter", () => getDoc(doc(db, "letters", l.id, "body", "content")), { refused: "lost" });
    const text = (body && body.text) || "";
    const song = body && body.song;
    if (song && song.rec) wanted.add(song.rec);
    return {
      ...base,
      about,
      written: iso(l.createdAt),
      opened: iso(l.openedAt),
      ...(body ? { text } : { unread: true }),
      underlined: goodLines(l.underlines, text).map(([a, b]) => text.slice(a, b)),
      places: goodLines(l.underlines, text).map(([a, b]) => `${a}-${b}`),
      stamps: Object.entries(l.stamps || {}).flatMap(([u, list]) => (list || []).map((stamp) => ({ stamp, by: name(u) }))),
      kept: !!(l.keptBy && Object.values(l.keptBy).some(Boolean)),
      song: song ? { title: song.title || "", artist: song.artist || "", ...(song.rec ? { rec: song.rec, ...(song.end ? { start: song.start || 0, end: song.end } : {}) } : { link: spotify(song.id) }) } : null,
    };
  });

  /* lines: each has all of their own; the other's only for days that have come */
  const first = dayKey(launchAt());
  const days = [];
  for (let k = first; k <= today && days.length < 1500; k = addDays(k, 1)) days.push(k);
  say("Lines");
  const own = ((await read("lines", "", () => getDocs(query(collection(db, isMaz ? "lines" : "herLines"), orderBy(documentId()))))) || []).map((d) => ({ day: d.id, from: name(uid), text: d.text }));
  const theirs = (
    await each(days, "Lines", async (k) => {
      const d = await read("lines", fmtLong(midnightOf(k)), () => (k === today ? readOpened : getDoc)(doc(db, isMaz ? "herLines" : "lines", k)));
      return d && { day: k, from: name(otherUid), text: d.text };
    })
  ).filter(Boolean);
  data.lines = [...own, ...theirs].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).map((l) => ({ ...l, ...(l.day > today ? { waiting: true } : {}) }));

  /* someday, the sky */
  if (!S.somedayLoaded) lost.push(["Someday", ""]);
  if (!S.starsLoaded) lost.push(["the sky", ""]);
  data.someday = S.someday.map((i) => ({ text: i.text, by: name(i.by), added: iso(i.createdAt), done: iso(i.doneAt), ...(i.doneAt ? { doneBy: name(i.doneBy) } : {}) }));
  data.stars = [...S.stars].filter((s) => s.count > 0).sort((a, b) => (a.id < b.id ? -1 : 1)).map((s) => ({ day: s.day, by: name(s.by), count: s.count }));

  /* the drawings in it: my own, and the other's that have opened */
  if (SHAPES) {
    try {
      check();
      const open = Date.now() >= launchAt();
      const all = open ? await hung() : [...(await myShapes()), ...(await theirs())];
      reads += Math.max(1, all.length);
      data.shapes = all.sort((a, b) => (a.id < b.id ? -1 : 1)).map((s) => ({ night: s.day, by: name(s.by), text: s.text, lines: s.lines, ...(s.day > today ? { waiting: true } : {}) }));
    } catch (e) {
      if (e.message === STOPPED) throw e;
      console.warn("copy shapes", e);
      lost.push(["the drawings in the sky", ""]);
    }
  }

  /* meanwhile: my own page of this month too, the other's only once it's open */
  const months = [];
  const now = monthKey();
  for (let m = [SIDE_C_START.slice(0, 7), now].sort()[0]; m <= now && months.length < 120; m = nextMonthKey(m)) months.push(m);
  data.meanwhile = (
    await each(months, "Meanwhile", async (m) => {
      const page = async (u) => {
        const d = await read("Meanwhile", fmtMonth(m), () => getDoc(doc(db, "meanwhile", `${m}_${u}`)));
        return ((d && d.text) || "").trim() ? { by: name(u), text: d.text } : null;
      };
      const pages = await Promise.all([page(uid), ...(m < now ? [page(otherUid)] : [])]);
      return { month: m, pages: pages.filter(Boolean), ...(m === now ? { sealed: `${name(otherUid)}'s page is sealed until ${fmtLong(nextMonthStart(m))}` } : {}) };
    })
  ).filter((m) => m.pages.length || m.sealed);

  /* songs picked for a day */
  say("Songs");
  // He may ask for hers one day at a time, up to today.
  const hers = isMaz
    ? (
        await each(days, "Songs of the day", async (k) => {
          const d = await read("songs of the day", fmtLong(midnightOf(k)), () => (k === today ? readOpened : getDoc)(doc(db, "songOfDay", k)));
          return d && { id: k, ...d };
        })
      ).filter(Boolean)
    : (await read("songs of the day", "", () => getDocs(query(collection(db, "songOfDay"), orderBy(documentId()))))) || [];
  const his = Object.keys((S.settings && S.settings.dailySongs && S.settings.dailySongs.dates) || {}).filter((k) => isMaz || k <= today);
  for (const k of his) for (const s of setSongsOn(k)) if (s.rec) wanted.add(s.rec);
  for (const d of hers) for (const s of herPicks(d)) if (s.rec) wanted.add(s.rec);
  const picks = [...hers.map((d) => ({ day: d.id, uid: nenaUid, songs: herPicks(d) })), ...his.map((k) => ({ day: k, uid: mazUid, songs: setSongsOn(k) }))].filter((p) => p.songs.length);

  /* his songs. He has all of them. She may have the ones whose day has come: only those are asked for,
     and a refusal is passed over in silence. */
  if (isMaz) {
    try {
      const list = await listRecordings();
      reads += list.length * 2;
      for (const r of list) recs.set(r.id, r);
    } catch (e) {
      console.warn("copy songs", e);
      lost.push(["your songs", ""]);
    }
  } else {
    for (const id of idsByDay()) wanted.add(id);
    await each([...wanted], "Songs", async (id) => {
      const r = await read("some of the songs", "", () => songDoc(id));
      if (r) recs.set(id, r);
    });
  }
  const known = (id) => recs.get(id);
  data.picks = picks
    .map((p) => ({
      day: p.day,
      by: name(p.uid),
      songs: p.songs.map((s) => (s.rec ? known(s.rec) && { title: known(s.rec).song.title, artist: known(s.rec).song.artist || "", rec: s.rec } : { title: s.title, artist: s.artist || "", link: spotify(s.id) })).filter(Boolean),
      ...(p.day > today ? { coming: true } : {}),
    }))
    .filter((p) => p.songs.length)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.by < b.by ? -1 : 1));

  /* the playlist, and why. His songs are apart in hers: the playlist page never has them. */
  const why = (key) => whysOf(key).map((w) => ({ by: name(w.uid), text: w.text }));
  const entry = (s) => ({ title: s.title, artist: s.artist || "", addedBy: s.by.map((k) => name(k === "N" ? nenaUid : mazUid)), why: why(s.key), ...(s.rec ? { rec: s.rec, picture: String(s.cover || "").startsWith("data:") ? s.cover : "" } : { link: spotify(s.id) }) });
  data.playlist = ourSongs([]).map((s) => ({ ...entry(s), ...(s.bday ? { forHerBirthday: true } : {}) }));
  if (isMaz) data.removed = ourSongs([], { removed: true }).map((s) => ({ ...entry(s), ...(s.bday ? { forHerBirthday: true } : {}) }));
  const sung = ourSongs([...recs.values()])
    .filter((s) => s.rec)
    .map((s) => ({ ...entry(s), length: fmtTime(recs.get(s.rec).duration), ...(isMaz ? { yourName: recs.get(s.rec).name || "", ...(s.bday ? { forHerBirthday: true } : {}) } : {}) }));
  if (sung.length) data[isMaz ? "yourOwnSongs" : "songsToKeep"] = sung; // hers never says who sang them

  /* Side B: the words once it's open, before that what the waiting page shows */
  const open = birthdayOpen();
  const b = birthdayAt();
  const list = await read("the tracklist", "", () => getDoc(doc(db, "teaser", "tracklist")));
  const hints = await each(hintDays().filter((k) => isMaz || k <= today), "Hints", async (k) => {
    const d = await read("hints", fmtLong(midnightOf(k)), () => getDoc(doc(db, "teaser", "hint-" + k)));
    return d && { day: k, text: d.text };
  });
  const record = isMaz || open ? await read("Side B", "", () => getDoc(doc(db, "birthday", "sideB")), { refused: "lost" }) : null;
  data.sideB = {
    ...(open ? {} : { sealed: b ? `sealed until ${fmtLong(b)}` : "sealed until February" }),
    tracklist: (list && list.titles) || [],
    hints: hints.filter(Boolean),
    ...(record ? { record: plain(record) } : {}),
  };

  /* Side A: the whole page, with its pictures */
  say("Side A");
  let sideA = null;
  check();
  try {
    const page = await sideAPage();
    reads++;
    if (page) {
      sideA = { page, pictures: await sideAPictures(page) };
      reads += sideA.pictures.size;
      data.sideA = { file: "side-a/index.html" };
    }
  } catch (e) {
    console.warn("copy side a", e);
    lost.push(["Side A", ""]);
  }

  const ideas = await read("suggestions", "", () => getDocs(query(collection(db, "suggestions"), orderBy("createdAt", "asc"))));
  data.suggestions = (ideas || []).map((x) => ({ text: x.text, when: iso(x.createdAt), added: !!x.addedAt }));

  return { data, sideA, songs: sung.map((s) => ({ rec: s.rec, title: s.title, artist: s.artist, size: recs.get(s.rec).size || 0, type: recs.get(s.rec).type })), lost, reads };
}

/** Database values as plain ones. */
function plain(v) {
  if (v && v.toDate) return iso(v);
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

/** Couldn't be read, in words: ["letters: a, b and 3 more", …]. */
function lossWords(lost) {
  const kinds = new Map();
  for (const [kind, what] of lost) (kinds.get(kind) || kinds.set(kind, []).get(kind)).push(what);
  return [...kinds].map(([kind, all]) => {
    const named = [...new Set(all.filter(Boolean))];
    return named.length ? `${kind}: ${named.slice(0, 5).join(", ")}${named.length > 5 ? ` and ${named.length - 5} more` : ""}` : kind;
  });
}

/* ---------------- the songs as files ---------------- */

const EXT = { "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac", "audio/mpeg": "mp3", "audio/wav": "wav" };
/** A file name every computer takes. */
export function fileName(title, artist, ext, taken) {
  const words = [title, artist].filter(Boolean).join(" - ");
  const clean = words
    .replace(/[\p{Cc}\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/gu, "")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, " ");
  const short = [...clean].slice(0, 80).join("").replace(/^[\s.]+|[\s.]+$/g, "") || "song";
  const safe = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(short.split(".")[0].trim()) ? "_" + short : short;
  for (let n = 1; ; n++) {
    const f = `${safe}${n > 1 ? ` (${n})` : ""}.${ext}`;
    if (!taken.has(f.toLowerCase())) return taken.add(f.toLowerCase()), f;
  }
}

/** One after the other. They stay as files of the browser, not as text or numbers in memory. */
async function fetchSongs(songs, { say, stopped }) {
  const files = new Map(); // rec → { name, blob }
  const taken = new Set();
  const lost = [];
  for (const [i, s] of songs.entries()) {
    const title = `Song ${i + 1} of ${songs.length}`;
    say(title);
    try {
      const { blob, type } = await songFile(s.rec, (p) => p < 1 && say(`${title}: ${Math.round(p * 100)}%`));
      files.set(s.rec, { name: fileName(s.title, s.artist, EXT[type] || "m4a", taken), blob });
    } catch (e) {
      console.warn("copy song", e);
      lost.push(["songs", s.title]);
    }
    if (stopped()) throw new Error(STOPPED);
  }
  return { files, lost };
}

/* ---------------- the page ---------------- */

const STYLE = `
:root{--bg:#f6efe4;--paper:#fffaf2;--line:#e3d5c2;--ink:#3a2e2a;--muted:#756055;--accent:#a83f5b;--rose:#a03c37;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#16131f;--paper:#221d2c;--line:#3a3150;--ink:#efe6d8;--muted:#a99db8;--accent:#e07a93;--rose:#ee9a8e;color-scheme:dark}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 "DM Sans", "Rubik","Segoe UI",system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:640px;margin:0 auto;padding:32px 16px 80px}
h1,h2,h3,.text,.line{font-family:"Fraunces", "Noto Naskh Arabic",Georgia,"Times New Roman",serif}
h1{font-size:34px;line-height:1.2;margin:0 0 6px}
h2{font-size:25px;margin:56px 0 12px}
h3{font-size:20px;line-height:1.35;margin:0 0 4px}
p{margin:0 0 .8em}
a{color:var(--accent)}
.muted,small{color:var(--muted);font-size:14px}
nav{display:flex;flex-wrap:wrap;gap:6px 16px;margin:20px 0}
nav a{padding:6px 0}
.people{display:flex;gap:22px;margin:18px 0}
.people span{display:inline-flex;align-items:center;gap:9px}
.people img,.cover{width:44px;height:44px;border-radius:4px;object-fit:cover}
.card{position:relative;background:var(--paper);border:1px solid var(--line);border-radius:4px;padding:20px 18px;margin:0 0 14px}
.sealed{border-style:dashed}
.top{display:flex;gap:12px;align-items:flex-start;margin:0 0 12px}
.top>div{min-width:0;flex:1}
.seal{flex:none;display:grid;place-items:center;width:38px;height:38px;border-radius:50%;color:#fff;font-size:18px;box-shadow:0 0 0 1px var(--line)}
.text{font-size:17.5px;line-height:1.7}
.text p,.line,h3,b,q{unicode-bidi:plaintext;text-align:start}
.stamps{display:flex;gap:10px;margin:12px 0 0}
.stamp{display:grid;place-items:center;width:36px;height:36px;border:1.5px dashed;border-radius:3px;font-size:18px;transform:rotate(-5deg)}
.stamp:nth-child(even){transform:rotate(6deg)}
.row{padding:11px 0;border-bottom:1px solid var(--line)}
.row small{display:block}
.line{font-style:italic;margin:0}
.done{text-decoration:line-through;color:var(--muted)}
.sky{display:block;width:100%;background:#16131f;border-radius:4px}
.shape{max-width:180px;margin:0 0 10px}
audio{display:block;width:100%;margin-top:8px}
.head{display:flex;gap:12px;align-items:center}
.head>div{min-width:0;flex:1}
.why{margin:6px 0 0;font-family:"Fraunces", "Noto Naskh Arabic",Georgia,serif;font-style:italic}
.pen{text-decoration:underline;text-decoration-color:#c0516e;text-decoration-thickness:2px;text-underline-offset:4px}
@media print{.card,.row{break-inside:avoid}nav,audio{display:none}}`;

const text = (t) => letterHtml(t);
const when = (k) => fmtLong(midnightOf(k));
const date = (t) => (t ? fmtLong(new Date(t)) : "");

/** `files`: rec → its name in the songs folder. */
export function pageHtml(data, files = new Map(), loss = []) {
  const src = (rec, part = "") => `songs/${encodeURIComponent(files.get(rec))}${part}`;
  const title = (s) => `<b>${esc(s.title)}</b>${s.artist ? ` <small>${esc(s.artist)}</small>` : ""}`;
  const song = (s) => {
    const part = s.end ? `#t=${+s.start},${+s.end}` : "";
    return `${title(s)}${s.end ? `<small>from ${fmtTime(s.start)} to ${fmtTime(s.end)}</small>` : ""}${s.rec ? (files.has(s.rec) ? `<audio controls preload="none" src="${esc(src(s.rec, part))}"></audio>` : "") : s.link ? ` <a href="${esc(s.link)}">on Spotify</a>` : ""}`;
  };
  const whys = (s) => (s.why || []).map((w) => `<p class="why"><small>${esc(w.by)}</small><bdi>${esc(w.text)}</bdi></p>`).join("");
  const notes = (s) => [`added by ${s.addedBy.join(" and ")}`, s.length, s.yourName, s.forHerBirthday && "for her birthday"].filter(Boolean).join(" · ");
  const list = (songs) => songs.map((s) => `<div class="row"><div class="head">${s.picture ? `<img class="cover" src="${esc(s.picture)}" alt="">` : ""}<div>${song(s)}<small>${esc(notes(s))}</small></div></div>${whys(s)}</div>`).join("");
  const sections = [];
  const section = (id, name, html) => html && sections.push([id, name, html]);

  section(
    "letters",
    "Letters",
    data.letters
      .map((l) => {
        const seal = `<span class="seal" style="background:${esc(l.seal.color)}">${esc(l.seal.glyph)}</span>`;
        if (l.sealed) return `<article class="card sealed"><div class="top">${seal}<div><h3>${esc(l.title)}</h3><small>from ${esc(l.from)} · ${esc(l.sealed)}</small></div></div></article>`;
        return `<article class="card"><div class="top">${seal}<div><h3>${esc(l.title)}</h3><small>${esc([`from ${l.from} to ${l.to}`, date(l.written), l.about, l.opened ? `read ${date(l.opened)}` : "not opened yet", l.kept && "kept"].filter(Boolean).join(" · "))}</small></div></div>
          ${l.unread ? `<p class="muted">This letter couldn't be read when the copy was made.</p>` : `<div class="text">${letterHtml(l.text, l.places)}</div>`}
          ${l.song ? `<div>${song(l.song)}</div>` : ""}
          ${l.stamps.length ? `<div class="stamps">${l.stamps.map((s) => `<span class="stamp" style="color:${stampColor(s.stamp)}" title="${esc(s.by)}">${esc(s.stamp)}</span>`).join("")}</div>` : ""}</article>`;
      })
      .join(""),
  );
  section("lines", "Lines", data.lines.map((l) => `<div class="row"><small>${when(l.day)} · from ${esc(l.from)}${l.waiting ? " · still to come" : ""}</small><p class="line">${esc(l.text)}</p></div>`).join(""));
  section("someday", "Someday", data.someday.map((i) => `<div class="row"><span class="${i.done ? "done" : ""}"><bdi>${esc(i.text)}</bdi></span><small>added by ${esc(i.by)}${i.done ? ` · done ${date(i.done)}` : ""}</small></div>`).join(""));
  section(
    "meanwhile",
    "Meanwhile",
    data.meanwhile.map((m) => `<article class="card"><h3>${esc(fmtMonth(m.month))}</h3>${m.pages.map((p) => `<small>${esc(p.by)}</small><div class="text">${text(p.text)}</div>`).join("")}${m.sealed ? `<small>${esc(m.sealed)}</small>` : ""}</article>`).join(""),
  );
  section("sky", "Our sky", data.stars.length ? skyHtml() : "");
  section(
    "shapes",
    "Drawings in the sky",
    (data.shapes || [])
      .map(
        (s) => `<article class="card"><svg class="sky shape" viewBox="0 0 100 140" aria-hidden="true">${linesHtml(s.lines)}</svg>
          <small>${when(s.night)} · drawn by ${esc(s.by)}${s.waiting ? " · still to come" : ""}</small>${s.text ? `<div class="text">${text(s.text)}</div>` : ""}</article>`,
      )
      .join(""),
  );
  section("songs", "Our songs", list(data.playlist));
  section("keep", data.yourOwnSongs ? "Your own songs" : "Songs to keep", list(data.yourOwnSongs || data.songsToKeep || []));
  section("removed", "Songs you removed", list(data.removed || []));
  section("days", "Songs picked for a day", data.picks.map((p) => `<div class="row"><small>${when(p.day)} · ${esc(p.by)}${p.coming ? " · still to come" : ""}</small>${p.songs.map((s) => `<div>${title(s)}</div>`).join("")}</div>`).join(""));
  section("side-a", "Side A", data.sideA ? `<p><a href="${data.sideA.file}">Play Side A</a></p>` : "");
  section("side-b", "Side B", sideBHtml(data.sideB));
  section("suggestions", "Suggestions", data.suggestions.map((x) => `<div class="row"><bdi>${ideaHtml(x.text)}</bdi><small>${date(x.when)}${x.added ? " · added ✓" : ""}</small></div>`).join(""));

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>Until Utopia</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Until Utopia</h1>
<p class="muted">Everything ${esc(data.for)} could open on ${date(data.made)}. It works without the internet. It holds private letters, so keep it somewhere safe.</p>
<div class="people">${data.people.map((p) => `<span>${p.picture ? `<img src="${esc(p.picture)}" alt="">` : ""}<bdi>${esc(p.name)}</bdi></span>`).join("")}</div>
${loss.length ? `<div class="card sealed"><h3>Not in this copy</h3><p>These couldn't be read when it was made. Make another one to have them.</p><ul>${loss.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
${files.size ? `<p class="muted">If a song won't play, take everything out of the zip first.</p>` : ""}
<nav>${sections.map(([id, name]) => `<a href="#${id}">${esc(name)}</a>`).join("")}</nav>
${sections.map(([id, name, html]) => `<section id="${id}"><h2>${esc(name)}</h2>${html}</section>`).join("\n")}
</main>
</body>
</html>`;
}

function skyHtml() {
  const nena = S.p.nenaUid;
  const n = (v) => v.toFixed(2);
  const total = S.stars.reduce((a, s) => a + (s.count || 0), 0);
  const scale = Math.min(1, Math.max(0.5, Math.sqrt(300 / Math.max(1, total))));
  const lines = joinedDays(S.stars, S.p).map(({ a, b }) => `<path d="M${n(a.x)} ${n(a.y)}L${n(b.x)} ${n(b.y)}" stroke="#a99db8" stroke-width=".25" opacity=".7"/>`);
  const stars = [...S.stars].flatMap((s) => starSpots(s, nena).map((p) => `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n(p.size * scale)}" fill="${s.by === nena ? "#ee9a8e" : "#efe6d8"}"/>`));
  return `<svg class="sky" viewBox="0 0 100 140" role="img" aria-label="Our sky">${lines.join("")}${stars.join("")}</svg>
    <p class="muted">${total} star${total === 1 ? "" : "s"}. ${esc(plainName(nena))}'s are pink, ${esc(plainName(S.p.mazUid))}'s are cream.</p>`;
}

function sideBHtml(b) {
  const list = (v) => (Array.isArray(v) ? v : []);
  const d = (b.record && b.record.data) || {};
  const part = (name, html) => (html ? `<article class="card"><h3>${name}</h3>${html}</article>` : "");
  const words = (t) => `<div class="text">${text(t)}</div>`;
  const row = (small, t) => `<div class="row">${small ? `<small>${esc(small)}</small>` : ""}<bdi>${esc(t)}</bdi></div>`;
  return [
    b.sealed ? `<p>★ ${esc(b.sealed)}</p>` : "",
    part("The tracklist", list(b.tracklist).map((t, i) => row(String(i + 1), t)).join("")),
    part("Hints", b.hints.map((h) => row(when(h.day), h.text)).join("")),
    part("The letter", d.LETTER ? words(d.LETTER) : ""),
    part("Not sent", list(d.UNSENT).map((u) => row([u.when, u.song].filter(Boolean).join(" · "), u.text)).join("")),
    part("Open when", list(d.OPEN_WHEN).map((o) => `<small>${esc([o.when, o.song].filter(Boolean).join(" · "))}</small>${words(o.text)}`).join("")),
    part("Reasons", list(d.REASONS).map((r) => row("", r)).join("")),
    part("The first chat", list(d.FIRST_CHAT).map((m) => row(m.by === "N" ? "her" : "him", m.text)).join("")),
    part("Achievements", list(d.ACHIEVEMENTS).map((a) => row([a.icon, a.title].filter(Boolean).join(" "), a.text)).join("")),
    part("Days", Object.entries(d.DAY_NOTES || {}).map(([k, t]) => row(k, t)).join("")),
  ].join("");
}

/* ---------------- the zip ---------------- */

const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** [{ name, blob }] → one zip, nothing squeezed (sound can't be). Only one file is in memory at a time. */
export async function makeZip(files, at = new Date()) {
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const date = ((at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const body = [];
  const index = [];
  let offset = 0;
  // The same fields twice: before each file, and in the list at the end.
  const head = (last, name, crc, size, where) => {
    const b = new Uint8Array((last ? 46 : 30) + name.length);
    const v = new DataView(b.buffer);
    v.setUint32(0, last ? 0x02014b50 : 0x04034b50, true);
    let o = 4;
    if (last) v.setUint16(o, 20, true), (o += 2);
    // needs 2.0, names in UTF-8, stored as it is
    for (const x of [20, 0x0800, 0, time, date]) v.setUint16(o, x, true), (o += 2);
    for (const x of [crc, size, size]) v.setUint32(o, x, true), (o += 4);
    v.setUint16(o, name.length, true);
    if (last) v.setUint32(42, where, true);
    b.set(name, last ? 46 : 30);
    return b;
  };
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const crc = crc32(new Uint8Array(await f.blob.arrayBuffer()));
    body.push(head(false, name, crc, f.blob.size), f.blob);
    index.push(head(true, name, crc, f.blob.size, offset));
    offset += 30 + name.length + f.blob.size;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, index.reduce((a, b) => a + b.length, 0), true);
  end.setUint32(16, offset, true);
  return new Blob([...body, ...index, end.buffer], { type: "application/zip" });
}

/** Without the ids only the database knows, and with the names of the song files. */
function forFile(data, files) {
  const clean = (v) => {
    if (Array.isArray(v)) return v.map(clean);
    if (!v || typeof v !== "object") return v;
    const { rec, places, ...rest } = v;
    return { ...Object.fromEntries(Object.entries(rest).map(([k, x]) => [k, k === "record" ? x : clean(x)])), ...(rec && files.has(rec) ? { file: `songs/${files.get(rec)}` } : {}) };
  };
  return clean(data);
}

/** Side A's confetti is a file of the site. Without it the page still works. */
const confetti = () =>
  fetch("assets/vendor/confetti-1.6.0.js")
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.status))))
    .catch(() => new Blob(["window.confetti = function () {};"]));

/** What gather() found, and the songs if they're wanted, as { blob, name, loss }. */
export async function build(got, { withSongs = false, say = () => {}, stopped = () => false } = {}) {
  const { files, lost } = withSongs ? await fetchSongs(got.songs, { say, stopped }) : { files: new Map(), lost: [] };
  say("Putting it together");
  const names = new Map([...files].map(([rec, f]) => [rec, f.name]));
  const loss = lossWords([...got.lost, ...lost]);
  const folder = `Until Utopia ${dayKey()}`;
  const blob = await makeZip([
    { name: `${folder}/Until Utopia.html`, blob: new Blob([pageHtml(got.data, names, loss)]) },
    { name: `${folder}/data.json`, blob: new Blob([JSON.stringify({ ...forFile(got.data, names), missing: loss }, null, 2)]) },
    ...[...files.values()].map((f) => ({ name: `${folder}/songs/${f.name}`, blob: f.blob })),
    ...(got.sideA
      ? [
          { name: `${folder}/side-a/index.html`, blob: new Blob([sideAHtml(got.sideA.page, (n) => `img/${n}`, "confetti.js")]) },
          { name: `${folder}/side-a/confetti.js`, blob: await confetti() },
          ...[...got.sideA.pictures].map(([n, blob]) => ({ name: `${folder}/side-a/img/${n}`, blob })),
        ]
      : []),
  ]);
  return { blob, name: `${folder}.zip`, loss };
}

/* ---------------- the sheet ---------------- */

const BIG = 150 * 1024 * 1024; // more than this is a lot for a phone

export function copySheet() {
  let stop = false;
  const stopped = () => stop;
  const s = openSheet(
    `<h3 class="sheet-title">Keep a copy</h3>
     <p>One file with everything you can open here today. It opens on a computer, without the internet.</p>
     <p class="muted small">It holds private letters, so keep it somewhere safe.</p>
     <div id="cy-box"><button class="btn btn-primary btn-block" id="cy-go">Get it ready</button></div>
     <p class="small" id="cy-say" aria-live="polite"></p>
     <p class="form-msg" id="cy-msg" role="alert"></p>`,
    { label: "Keep a copy", onClose: () => (stop = true) },
  );
  const box = $("#cy-box", s.el);
  const msg = $("#cy-msg", s.el);
  const say = (t) => !stop && ($("#cy-say", s.el).textContent = t ? t + "…" : "");
  const failed = (e, again) => {
    if (stop) return;
    console.warn("copy", e);
    say("");
    msg.textContent = navigator.onLine ? "That didn't work. Try again." : "No connection right now. Try again when you're back online.";
    again();
  };

  const start = () => {
    box.innerHTML = `<button class="btn btn-primary btn-block" id="cy-go">Get it ready</button>`;
    $("#cy-go", box).onclick = async () => {
      msg.textContent = "";
      if (!navigator.onLine) return void (msg.textContent = "No connection right now. Try again when you're back online.");
      box.innerHTML = "";
      say("Reading");
      try {
        const got = await gather({ say, stopped });
        if (stop) return;
        got.songs.length ? choose(got) : finish(got, false);
      } catch (e) {
        failed(e, start);
      }
    };
  };

  /* His songs are the big part, so they're a choice. */
  const choose = (got) => {
    const n = got.songs.length;
    const size = got.songs.reduce((a, x) => a + x.size, 0);
    say("");
    box.innerHTML = `
      <p>${S.p.isMaz ? "Put your own songs in too?" : "Some songs can go in too, to hear without the internet."} ${n === 1 ? "It's one song" : `They're ${n} songs`}, ${esc(fmtSize(size))}.${size > BIG ? " That's a lot for a phone: better on a computer." : ""}</p>
      <div class="row-actions"><button class="btn btn-quiet" id="cy-no">Without ${n === 1 ? "it" : "them"}</button><button class="btn btn-primary" id="cy-yes">With ${n === 1 ? "it" : "them"}</button></div>`;
    $("#cy-no", box).onclick = () => finish(got, false);
    $("#cy-yes", box).onclick = () => finish(got, true);
    $("#cy-yes", box).focus({ preventScroll: true });
  };

  const finish = async (got, withSongs) => {
    msg.textContent = "";
    box.innerHTML = "";
    try {
      const made = await build(got, { withSongs, say, stopped });
      if (stop) return;
      say("");
      box.innerHTML = `
        ${made.loss.length ? `<p>These couldn't be read, so they're not in it:</p><ul class="cy-lost">${made.loss.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
        <p>It's ready: ${esc(fmtSize(made.blob.size))}.</p>
        <button class="btn btn-primary btn-block" id="cy-save">Save it</button>
        ${made.loss.length ? `<button class="link small" id="cy-again">try again from the start</button>` : ""}`;
      $("#cy-save", box).onclick = () => save(made);
      if ($("#cy-again", box)) $("#cy-again", box).onclick = start;
      $("#cy-save", box).focus({ preventScroll: true });
    } catch (e) {
      failed(e, () => (got.songs.length ? choose(got) : start()));
    }
  };
  start();
}

/* An iPhone saves files from its share list; everything else downloads them. */
async function save({ blob, name }) {
  const file = new File([blob], name, { type: "application/zip" });
  if (isIOS() && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e.name === "AbortError") return;
      console.warn("share", e);
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
  toast("Saved with your downloads");
}

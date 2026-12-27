/* Songs: Spotify links, song rows, and the song picker. (Which song a day gets: daily.js.) */
import { UNIQUE, toSong } from "./playlist.js";
import { $, $$, esc, openSheet, toast } from "./ui.js";
import { RECORDINGS, SPOTIFY } from "./config.js";
import { S } from "./state.js";
import { songKey } from "./player.js";
import { okCover } from "./picture.js";
import { dayKey } from "./time.js";
import { MAX_PICKS, pickKey } from "./picks.js";
import { removedIds, recKey, adderOf } from "./daily.js";
import { isMarked } from "./recordings.js";
import { whysOf } from "./whys.js";
import { openedSongs } from "./opened.js";
import { suggestSong } from "./suggestions.js";

/* Who added each song, as a list. */
const adders = (key) => (adderOf(key) === "B" ? ["M", "N"] : [adderOf(key)]);

/** The playlist (without what Maz took out) and his recordings as one list, newest first:
    { key, id | rec, title, artist, cover, by: ["M","N"], bday (for her birthday: only he ever knows), fits(filter, words) }. */
export function ourSongs(recs = [], { removed = false } = {}) {
  const gone = removedIds();
  const entry = (e, words) => ({ ...e, bday: S.p.isMaz && isMarked(e.key), fits: (by, q) => (!by || e.by.includes(by)) && words.toLowerCase().includes(q.trim().toLowerCase()) });
  const list = (SPOTIFY ? UNIQUE : []).filter((s) => gone.has(s.id) === removed)
    .reverse()
    .map((s) => entry({ ...toSong(s), key: s.id, date: s.date, by: adders(s.id) }, `${s.title} ${s.artist}`));
  const out = [];
  for (const r of recs) {
    const date = r.createdAt ? dayKey(r.createdAt.toDate()) : "9";
    while (list.length && list[0].date > date) out.push(list.shift());
    const { title, artist = "", cover } = r.song;
    out.push(entry({ key: recKey(r.id), rec: r.id, note: r.name || "", title, artist, cover: okCover(cover), date, by: adders(recKey(r.id)) }, `${title} ${artist} ${r.name || ""}`));
  }
  return [...out, ...list];
}

/** The artist, and his own name for a take (`note`: only in his lists). */
export const underTitle = (s) => `<small>${esc(s.artist)}${s.note ? `${s.artist ? " · " : ""}<bdi>${esc(s.note)}</bdi>` : ""}</small>`;

const uidOf = (k) => (k === "N" ? S.p.nenaUid : S.p.mazUid);
/** Who added it: picture and name, both of them when both did. */
export const adderHtml = (s, word = "added by", more = "") =>
  `<small class="by"><span class="sr-only">${word}</span>${s.by.map((k) => `<span class="by-one">${S.p.face(uidOf(k))}${S.p.htmlOf(uidOf(k))}</span>`).join(`<span class="sr-only">and</span>`)}${more}</small>`;

const whyMark = `<span class="why-mark"><span aria-hidden="true">❝</span><span class="sr-only">with a line about why</span></span>`;
/** Everything a list row says about a song. `mark`: a small sign that somebody wrote why it's here. */
export const rowText = (s, { mark = true } = {}) => `${coverHtml(s)}<span class="pick-text"><b>${esc(s.title)}</b>${underTitle(s)}${adderHtml(s, "added by", mark && whysOf(s.key).length ? whyMark : "")}${s.bday ? `<small class="os-bday">for her birthday</small>` : ""}</span>`;

/** Him, her or both, to choose from. `now`: "M", "N", "B" or "" (not the same for all). */
export const adderChoice = (now) => `
  <div class="chips chips-small by-choice" role="radiogroup" aria-label="Added by">
    ${["M", "N", "B"]
      .map((k) => {
        const uids = k === "B" ? [S.p.mazUid, S.p.nenaUid] : [uidOf(k)];
        return `<button type="button" class="chip${k === now ? " on" : ""}" role="radio" aria-checked="${k === now}" data-who="${k}">${uids.map((u) => S.p.face(u)).join("")}${k === "B" ? "<span>Both</span>" : S.p.htmlOf(uids[0])}</button>`;
      })
      .join("")}
  </div>`;

export const coverHtml = (s) => (s.cover ? `<img src="${esc(s.cover)}" alt="" width="40" height="40" loading="lazy" />` : `<span class="cover-blank" aria-hidden="true">♪</span>`);

/** All, or added by one of them. */
export const songFilters = () => `
  <div class="chips chips-small" role="radiogroup" aria-label="Show">
    ${[
      ["", "All"],
      ["N", `Added by ${S.p.isNena ? "you" : S.p.htmlOf(S.p.nenaUid)}`],
      ["M", `Added by ${S.p.isMaz ? "you" : S.p.htmlOf(S.p.mazUid)}`],
    ]
      .map(([k, t]) => `<button type="button" class="chip${k ? "" : " on"}" role="radio" aria-checked="${!k}" data-by="${k}">${t}</button>`)
      .join("")}
  </div>`;
export function filterSongs(el, chosen) {
  $$("[data-by]", el).forEach(
    (b) =>
      (b.onclick = () => {
        $$("[data-by]", el).forEach((x) => {
          x.classList.toggle("on", x === b);
          x.setAttribute("aria-checked", x === b);
        });
        chosen(b.dataset.by);
      }),
  );
}

export function trackIdFrom(text) {
  const t = String(text || "").trim();
  const m = /open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/([A-Za-z0-9]{22})/.exec(t) || /^spotify:track:([A-Za-z0-9]{22})$/.exec(t);
  return m ? m[1] : null;
}

/** Title + cover from Spotify oEmbed (no artist there). */
export async function resolveLink(id) {
  const fromList = UNIQUE.find((s) => s.id === id);
  if (fromList) return toSong(fromList);
  try {
    const r = await fetch("https://open.spotify.com/oembed?url=" + encodeURIComponent("https://open.spotify.com/track/" + id));
    if (!r.ok) throw new Error("oembed " + r.status);
    const j = await r.json();
    return { id, title: j.title || "a song", artist: "", cover: j.thumbnail_url || "" };
  } catch {
    return { id, title: "a song", artist: "", cover: "" };
  }
}

/** A tappable song row. */
export function songRow(song, { label = "", cls = "", mark = "", at = "" } = {}) {
  if (!song) return "";
  return `
    <button class="song-row ${cls}" data-play-song='${at === "" ? esc(JSON.stringify(song)) : ""}'${at === "" ? "" : ` data-at="${at}"`} data-song-id="${esc(songKey(song))}">
      <span class="sr-only">Play</span>
      ${song.cover ? `<img src="${esc(song.cover)}" alt="" width="48" height="48" loading="lazy" />` : `<span class="cover-blank" aria-hidden="true">♪</span>`}
      <span class="song-meta">
        ${label ? `<span class="meta">${esc(label)}</span>` : ""}
        <span class="song-title">${esc(song.title)}</span>
        ${song.artist ? `<span class="song-artist">${esc(song.artist)}</span>` : ""}
      </span>
      ${mark}
      <span class="play" aria-hidden="true">▶</span>
    </button>`;
}

/* A long queue shows its beginning, so Home stays calm. */
const FEW = 3;
let shownAll = ""; // the day he or she asked for all of them
const moreHtml = (n, open) => (open ? "show fewer" : `show all ${n} songs`);

/** Today's songs: the first as a card, the others as a numbered list below. Any of them plays from there on. */
export function queueCard(queue, label, { mark = "" } = {}) {
  const [a, ...rest] = queue;
  if (!a) return ""; // nothing is on
  if (!rest.length) return songRow(a.song, { label, mark, cls: "card" });
  const fold = rest.length > FEW + 1;
  const open = !fold || shownAll === dayKey();
  return `
    <div class="queue" data-queue='${esc(JSON.stringify(queue.map((q) => q.song)))}'>
      ${songRow(a.song, { label, mark, cls: "card", at: 0 })}
      <ol class="queue-list" start="2">
        ${rest
          .map(
            (q, k) => `<li${!open && k >= FEW ? " hidden" : ""}><button class="pick-row queue-row" data-play-song data-at="${k + 1}" data-song-id="${esc(songKey(q.song))}"><span class="queue-n" aria-hidden="true">${k + 2}</span>${coverHtml(q.song)}<span class="pick-text"><span class="sr-only">Play</span><b>${esc(q.song.title)}</b><small>${esc(q.song.artist)}</small>${adderHtml(q, "picked by")}</span></button></li>`,
          )
          .join("")}
      </ol>
      ${fold ? `<button class="link small queue-all" data-queue-all aria-expanded="${open}">${moreHtml(queue.length, open)}</button>` : ""}
    </div>`;
}
/** "show all", and back. */
export function showQueue(b) {
  const open = b.getAttribute("aria-expanded") !== "true";
  shownAll = open ? dayKey() : "";
  const rows = $$(".queue-list > li", b.closest(".queue"));
  rows.forEach((li, k) => (li.hidden = !open && k >= FEW));
  b.setAttribute("aria-expanded", open);
  b.textContent = moreHtml(rows.length + 1, open);
}

/** Sheet: Maz's own songs to pick from, for both of them. Resolves a song or null.
    She has the ones on the shelf (shelf.js), whole; `recordings: "parts"` lets him take a part, for letters.
    `link`: a Spotify link instead, only to copy its title, artist and cover. */
export const pickSong = (o = {}) => picker(o);

/** Several, in an order: up to ten for a day. `picked` is what's there now. Saving is `save(songs)`:
    the sheet stays until it says true. `draft` names the day, so a slip of the finger loses nothing. */
export const pickSongs = ({ picked = [], ...o }) => picker({ ...o, many: { picked } });

const drafts = new Map(); // not saved when the sheet closed
export const forgetDrafts = () => drafts.clear();

function picker({ title = "Add a song", recordings = "", link = false, many = null, draft = "", save } = {}) {
  const mine = !!(RECORDINGS && !link);
  const search = !link || SPOTIFY;
  return new Promise((resolve) => {
    let done = false;
    const closed = () => {
      if (done) return;
      if (many) changed() ? drafts.set(draft, picks) : drafts.delete(draft);
      resolve(null);
    };
    // What's chosen, in order (only when choosing several).
    const before = many ? many.picked : [];
    let picks = (many && drafts.get(draft)) || [...before];
    const order = (l) => l.map(pickKey).join(" ");
    const changed = () => order(picks) !== order(before);
    const place = (key) => picks.findIndex((s) => pickKey(s) === key);
    const sheet = openSheet(
      `<h3 class="sheet-title">${esc(title)}</h3>
       ${
         many
           ? `<div class="chips chips-small" role="radiogroup" aria-label="Choose or put in order"><button type="button" class="chip" role="radio" id="pk-choose">Choose</button><button type="button" class="chip" role="radio" id="pk-order"></button></div>
       <div id="pk-list" hidden><ol class="pk-list"></ol><p class="sr-only" id="pk-said" aria-live="polite"></p></div>`
           : ""
       }
       <div id="pk-find">
       <div${search ? "" : " hidden"}>
       <label class="field">
         <span>Search our songs</span>
         <input type="search" id="song-q" autocomplete="off" placeholder="title or artist" />
       </label>
       ${songFilters()}
       <div class="song-results" id="song-results"></div>
       </div>
       ${link || !S.p.isNena ? "" : `<p class="pk-suggest"><span class="muted">Not here?</span> <button type="button" class="link" id="pk-suggest">Suggest a song to be added</button></p>`}
       <div${link ? "" : " hidden"}>
       <label class="field">
         <span>Spotify link</span>
         <input type="url" id="song-link" inputmode="url" autocomplete="off" placeholder="https://open.spotify.com/track/…" />
       </label>
       <label class="field" id="artist-field" hidden>
         <span>Artist (optional)</span>
         <input type="text" id="song-artist" autocomplete="off" />
       </label>
       <div id="link-preview"></div>
       <p class="muted small" id="link-msg" hidden></p>
       </div>
       </div>
       ${many ? `<div class="pk-foot"><p class="muted small" id="pk-msg" aria-live="polite"></p><button class="btn btn-primary btn-block" id="pk-save"></button></div>` : ""}`,
      { onClose: () => closed(), label: title, className: many ? "sheet-many" : "" },
    );
    const el = sheet.el;
    const results = $("#song-results", el);
    const finish = (song) => {
      done = true;
      sheet.close();
      resolve(song);
    };
    const number = (key) => {
      const i = place(key);
      return `<i class="pk-n">${i < 0 ? "" : `<span class="sr-only">number </span>${i + 1}`}</i>`;
    };
    /** Adds one, or takes it out. */
    const toggle = (song) => {
      const i = place(pickKey(song));
      if (i >= 0) picks.splice(i, 1);
      else if (picks.length >= MAX_PICKS) return void toast("Ten songs at most for one day.");
      else picks.push(song);
      paintPicks();
      return true;
    };

    let by = "";
    let recs = [];
    let theirs = null; // views/recordings.js, only for him
    let looking = mine;
    let missed = false;
    const render = () => {
      const list = ourSongs(recs).filter((s) => s.fits(by, $("#song-q", el).value));
      results.innerHTML = looking
        ? `<p class="muted small none">looking…</p>`
        : list.length
          ? list.map((s) => `<button class="pick-row" data-key="${esc(s.key)}"${many ? ` aria-pressed="${place(s.key) >= 0}"` : ""}>${rowText(s)}${many ? number(s.key) : ""}</button>`).join("")
          : `<p class="muted small none">${!recs.length && !SPOTIFY ? (missed ? "The songs couldn't load right now." : "No songs here yet.") : "Nothing by that name here."}</p>`;
      results.scrollTop = 0;
    };
    const view = (list) => {
      $("#pk-list", el).hidden = !list;
      $("#pk-find", el).hidden = list;
      for (const [id, on] of [["pk-order", list], ["pk-choose", !list]]) {
        $("#" + id, el).classList.toggle("on", on);
        $("#" + id, el).setAttribute("aria-checked", on);
      }
    };
    const named = (s) => {
      const r = s.rec && recs.find((x) => x.id === s.rec);
      return r ? { ...r.song, artist: r.song.artist || "", note: r.name, cover: okCover(r.song.cover) } : s.rec ? { title: S.p.isMaz ? "a song of yours" : "a song", artist: "", ...s } : s;
    };
    function paintPicks() {
      for (const b of $$("[data-key]", results)) {
        b.setAttribute("aria-pressed", place(b.dataset.key) >= 0);
        $(".pk-n", b).outerHTML = number(b.dataset.key);
      }
      const n = picks.length;
      $("#pk-order", el).textContent = n ? `In order · ${n}` : "In order";
      $(".pk-list", el).innerHTML =
        picks
          .map((s, i) => {
            const { title, artist, note } = named(s);
            const btn = (act, sign, what, off) => `<button class="pk-btn" data-act="${act}" aria-label="${what}"${off ? ` aria-disabled="true"` : ""}><span aria-hidden="true">${sign}</span></button>`;
            return `<li data-pick="${esc(pickKey(s))}"><span class="pk-n" aria-hidden="true">${i + 1}</span><span class="pick-text"><b>${esc(title)}</b>${underTitle({ artist, note })}</span>${btn("up", "▲", `Move ${esc(title)} up`, !i)}${btn("down", "▼", `Move ${esc(title)} down`, i === n - 1)}${btn("out", "×", `Take out ${esc(title)}`)}</li>`;
          })
          .join("") || `<li class="muted small none">Nothing chosen yet.</li>`;
      const b = $("#pk-save", el);
      b.disabled = !changed();
      b.textContent = n || !before.length ? `Save${n ? ` ${n} song${n === 1 ? "" : "s"}` : ""}` : "Save with none";
      $("#pk-msg", el).textContent = !n && before.length ? "With none, the day gets its song by itself." : drafts.has(draft) ? "You hadn't saved these yet." : n >= MAX_PICKS ? "That's ten, the most for one day." : n > 1 ? "They play in this order, one after the other." : "";
    }
    const saveAll = async () => {
      const b = $("#pk-save", el);
      if (b.getAttribute("aria-busy")) return;
      b.setAttribute("aria-busy", "true");
      b.textContent = "Saving…";
      const list = [...picks];
      if (await save(list)) {
        drafts.delete(draft);
        return finish(list);
      }
      b.removeAttribute("aria-busy");
      if (el.isConnected) paintPicks();
    };
    if (many) {
      $("#pk-choose", el).onclick = () => view(false);
      $("#pk-order", el).onclick = () => view(true);
      $("#pk-save", el).onclick = saveAll;
      $(".pk-list", el).addEventListener("click", (e) => {
        const b = e.target.closest("[data-act]");
        if (!b || b.getAttribute("aria-disabled")) return;
        const key = b.closest("li").dataset.pick;
        const act = b.dataset.act;
        const i = place(key);
        const [song] = picks.splice(i, 1);
        const to = act === "up" ? i - 1 : i + 1;
        if (act !== "out") picks.splice(to, 0, song);
        paintPicks();
        const { title } = named(song);
        $("#pk-said", el).textContent = act === "out" ? `${title} is out` : `${title} is number ${to + 1} of ${picks.length}`;
        // The same button of the same song keeps the focus; after taking one out, the next one's.
        const li = $$("[data-pick]", el)[act === "out" ? Math.min(i, picks.length - 1) : to];
        (li ? $(`[data-act="${act}"]`, li) : $("#pk-choose", el)).focus({ preventScroll: true });
        if (li) li.scrollIntoView({ block: "nearest" });
      });
    }
    if (mine) {
      const show = () => {
        looking = false;
        if (!el.isConnected) return;
        render();
        if (many) paintPicks();
      };
      const slow = setTimeout(show, 4000); // the playlist doesn't wait longer than this
      (S.p.isMaz
        ? import("./views/recordings.js").then(async (m) => {
            theirs = m;
            recs = m.recordings() || (await m.loadList());
          })
        : openedSongs().then((l) => {
            recs = l;
            missed = !l.length && !navigator.onLine;
          })
      )
        .catch((e) => {
          missed = true;
          console.warn("recordings", e);
        })
        .then(() => {
          clearTimeout(slow);
          show();
        });
    }
    render();
    if (many) {
      paintPicks();
      view(picks.length > 0);
    }
    $("#song-q", el).addEventListener("input", render);
    filterSongs(el, (k) => {
      by = k;
      render();
    });
    results.addEventListener("click", async (e) => {
      const b = e.target.closest(".pick-row");
      const s = b && ourSongs(recs).find((x) => x.key === b.dataset.key);
      if (!s) return;
      if (many) return toggle(s.rec ? { rec: s.rec, title: s.title, artist: s.artist } : toSong(s));
      if (!s.rec) return finish(toSong(s));
      if (!theirs) return finish({ rec: s.rec, title: s.title, artist: s.artist, cover: s.cover });
      const song = await theirs.useRecording(recs.find((r) => r.id === s.rec), { parts: recordings === "parts" });
      if (song) finish(song);
    });

    if ($("#pk-suggest", el)) $("#pk-suggest", el).onclick = () => suggestSong($("#song-q", el).value);

    let linkSong = null;
    const msg = $("#link-msg", el);
    $("#song-link", el).addEventListener("input", async (e) => {
      const id = trackIdFrom(e.target.value);
      $("#link-preview", el).innerHTML = "";
      linkSong = null;
      if (!e.target.value.trim()) {
        msg.hidden = true;
        $("#artist-field", el).hidden = true;
        return;
      }
      if (!id) {
        msg.hidden = false;
        msg.textContent = "That doesn't look like a Spotify track link.";
        return;
      }
      msg.hidden = false;
      msg.textContent = "Finding it…";
      const song = await resolveLink(id);
      if (trackIdFrom($("#song-link", el).value) !== id) return;
      linkSong = song;
      msg.hidden = true;
      $("#artist-field", el).hidden = !!song.artist;
      $("#link-preview", el).innerHTML = `
        <div class="pick-row pick-row--static">
          ${song.cover ? `<img src="${esc(song.cover)}" alt="" width="40" height="40" />` : ""}
          <span><b>${esc(song.title)}</b><small>${esc(song.artist || "from Spotify")}</small></span>
        </div>
        <button class="btn btn-primary btn-block" id="use-link">${many ? "Add this song" : "Use this song"}</button>`;
      $("#use-link", el).onclick = () => {
        const artist = $("#song-artist", el).value.trim();
        const song = { ...linkSong, artist: linkSong.artist || artist.slice(0, 80) };
        if (!many) return finish(song);
        if (place(song.id) >= 0) return toast("That one is in already.");
        if (!toggle(song)) return;
        toast(`Added as number ${picks.length}`);
        $("#song-link", el).value = $("#song-artist", el).value = "";
        $("#link-preview", el).innerHTML = "";
        $("#artist-field", el).hidden = true;
        $("#song-link", el).focus({ preventScroll: true });
      };
    });
  });
}

export function songEquals(a, b) {
  return a && b && a.id === b.id;
}

export const allSongButtons = (root) => $$("[data-play-song]", root);

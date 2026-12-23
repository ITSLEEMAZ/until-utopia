/* Songs: Spotify links, song rows, and the song picker. (Which song a day gets: daily.js.) */
import { PLAYLIST, UNIQUE, toSong } from "./playlist.js";
import { $, $$, esc, openSheet } from "./ui.js";
import { RECORDINGS } from "./config.js";
import { S } from "./state.js";
import { songKey } from "./player.js";
import { okCover } from "./picture.js";
import { dayKey } from "./time.js";
import { removedIds, recKey } from "./daily.js";

/* Who added each song (one was added by both). */
const addedBy = (id, who) => PLAYLIST.some((s) => s.id === id && s.by === who);

/** The playlist (without what Maz took out) and his recordings as one list, newest first:
    { key, id | rec, title, artist, cover, by: ["N","M"] | ["R"], fits(filter, words) }. */
export function ourSongs(recs = [], { removed = false } = {}) {
  const gone = removedIds();
  const entry = (e, words) => ({ ...e, fits: (by, q) => (!by || e.by.includes(by)) && words.toLowerCase().includes(q.trim().toLowerCase()) });
  const list = UNIQUE.filter((s) => gone.has(s.id) === removed)
    .reverse()
    .map((s) => entry({ ...toSong(s), key: s.id, date: s.date, by: ["N", "M"].filter((k) => addedBy(s.id, k)) }, `${s.title} ${s.artist}`));
  const out = [];
  for (const r of recs) {
    const date = r.createdAt ? dayKey(r.createdAt.toDate()) : "9";
    while (list.length && list[0].date > date) out.push(list.shift());
    const { title, artist = "", cover } = r.song;
    out.push(entry({ key: recKey(r.id), rec: r.id, note: r.name || "", title, artist, cover: okCover(cover), date, by: ["R"] }, `${title} ${artist} ${r.name || ""}`));
  }
  return [...out, ...list];
}

/** Only he sees these: the mark, and his own name for that take. */
export const recMark = (s) => (s.rec ? ` <span class="rec-mark">recording</span>${s.note ? ` <bdi>${esc(s.note)}</bdi>` : ""}` : "");

export const coverHtml = (s) => (s.cover ? `<img src="${esc(s.cover)}" alt="" width="40" height="40" loading="lazy" />` : `<span class="cover-blank" aria-hidden="true">♪</span>`);

/** All, added by one of them, and (for Maz, where they're offered) his recordings. */
export const songFilters = ({ recordings = false } = {}) => `
  <div class="chips chips-small" role="radiogroup" aria-label="Show">
    ${[
      ["", "All"],
      ["N", `Added by ${S.p.isNena ? "you" : S.p.htmlOf(S.p.nenaUid)}`],
      ["M", `Added by ${S.p.isMaz ? "you" : S.p.htmlOf(S.p.mazUid)}`],
      recordings && ["R", "My recordings"],
    ]
      .filter(Boolean)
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
export function songRow(song, { label = "", cls = "", mark = "", next = null, word = "" } = {}) {
  if (!song) return "";
  return `
    <button class="song-row ${cls}" data-play-song='${esc(JSON.stringify(song))}'${next ? ` data-next='${esc(JSON.stringify(next))}'` : ""} data-song-id="${esc(songKey(song))}" aria-label="Play ${esc(song.title)}">
      ${song.cover ? `<img src="${esc(song.cover)}" alt="" width="48" height="48" loading="lazy" />` : `<span class="cover-blank" aria-hidden="true">♪</span>`}
      <span class="song-meta">
        ${label || word ? `<span class="meta">${word ? `<i>${esc(word)}</i>` : ""}${esc(label)}</span>` : ""}
        <span class="song-title">${esc(song.title)}</span>
        ${song.artist ? `<span class="song-artist">${esc(song.artist)}</span>` : ""}
      </span>
      ${mark}
      <span class="play" aria-hidden="true">▶</span>
    </button>`;
}

/** Today's card: the first song, and the second one quietly below. */
export function queueCard(queue, label, opts = {}) {
  const [a, b] = queue;
  return (
    songRow(a.song, { ...opts, ...label(a), cls: b ? "card has-next" : "card", next: b && b.song }) +
    (b ? songRow(b.song, { ...label(b, true), cls: "song-next" }) : "")
  );
}

/** Sheet: search the playlist or paste a Spotify link. Resolves a song or null.
    `recordings` (Maz only) puts his among them: "parts" for letters, "whole" for a date. */
export function pickSong({ title = "Add a song", recordings = "" } = {}) {
  const mine = !!(RECORDINGS && recordings && S.p.isMaz);
  return new Promise((resolve) => {
    let done = false;
    const sheet = openSheet(
      `<h3 class="sheet-title">${esc(title)}</h3>
       <label class="field">
         <span>Search our ${mine ? "songs" : "playlist"}</span>
         <input type="search" id="song-q" autocomplete="off" placeholder="title or artist" />
       </label>
       ${songFilters({ recordings: mine })}
       <div class="song-results" id="song-results"></div>
       <div class="or"><span>or paste a Spotify link</span></div>
       <label class="field">
         <span class="sr-only">Spotify link</span>
         <input type="url" id="song-link" inputmode="url" autocomplete="off" placeholder="https://open.spotify.com/track/…" />
       </label>
       <label class="field" id="artist-field" hidden>
         <span>Artist (optional)</span>
         <input type="text" id="song-artist" autocomplete="off" />
       </label>
       <div id="link-preview"></div>
       <p class="muted small" id="link-msg" hidden></p>`,
      { onClose: () => !done && resolve(null), label: title },
    );
    const el = sheet.el;
    const results = $("#song-results", el);
    const finish = (song) => {
      done = true;
      sheet.close();
      resolve(song);
    };

    let by = "";
    let recs = [];
    let theirs = null; // views/recordings.js, only for him
    let looking = mine;
    const render = () => {
      const list = ourSongs(recs).filter((s) => s.fits(by, $("#song-q", el).value));
      results.innerHTML = looking
        ? `<p class="muted small none">looking…</p>`
        : list.length
          ? list.map((s) => `<button class="pick-row" data-key="${esc(s.key)}">${coverHtml(s)}<span><b>${esc(s.title)}</b><small>${esc(s.artist)}${recMark(s)}</small></span></button>`).join("")
          : `<p class="muted small none">Nothing by that name ${by || mine ? "here" : "in our playlist"}.</p>`;
      results.scrollTop = 0;
    };
    if (mine) {
      const show = () => {
        looking = false;
        if (el.isConnected) render();
      };
      const slow = setTimeout(show, 4000); // the playlist doesn't wait longer than this
      import("./views/recordings.js")
        .then(async (m) => {
          theirs = m;
          recs = m.recordings() || (await m.loadList());
        })
        .catch((e) => console.warn("recordings", e))
        .then(() => {
          clearTimeout(slow);
          show();
        });
    }
    render();
    $("#song-q", el).addEventListener("input", render);
    filterSongs(el, (k) => {
      by = k;
      render();
    });
    results.addEventListener("click", async (e) => {
      const b = e.target.closest(".pick-row");
      const s = b && ourSongs(recs).find((x) => x.key === b.dataset.key);
      if (!s) return;
      if (!s.rec) return finish(toSong(s));
      const song = await theirs.useRecording(recs.find((r) => r.id === s.rec), { parts: recordings === "parts" });
      if (song) finish(song);
    });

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
        <button class="btn btn-primary btn-block" id="use-link">Use this song</button>`;
      $("#use-link", el).onclick = () => {
        const artist = $("#song-artist", el).value.trim();
        finish({ ...linkSong, artist: linkSong.artist || artist.slice(0, 80) });
      };
    });
  });
}

export function songEquals(a, b) {
  return a && b && a.id === b.id;
}

export const allSongButtons = (root) => $$("[data-play-song]", root);

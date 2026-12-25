/* Records → Our songs, for both: the playlist, and why each song is on it. Nothing removed, no birthday
   marks. For her also his own songs, to hear and read, but only the ones that have opened for her:
   nothing says that there are more. */
import { S } from "../state.js";
import { $, $$, esc, openSheet } from "../ui.js";
import { toSong } from "../playlist.js";
import { ourSongs, songFilters, filterSongs, songRow, rowText } from "../songs.js";
import { whyHtml, mountWhy } from "../whys.js";
import { openedSongs } from "../opened.js";

let root;
let by = "";

let his = []; // opened ones

const songs = () => ourSongs(his).map((s) => ({ ...s, bday: false }));

/** Asks again only for what it hasn't asked for today. */
export async function loadHis() {
  if (!S.p.isNena) return;
  const el = root;
  const list = await openedSongs().catch(() => his);
  if (el !== root || !S.p || JSON.stringify(list) === JSON.stringify(his)) return;
  his = list;
  paintOurSongs();
}

export function mountOurSongs(el, back) {
  root = el;
  by = "";
  his = [];
  root.innerHTML = `
    ${back}
    <h1 class="page-title">Our songs</h1>
    <p class="muted">The playlist, and why each one is on it.</p>
    <label class="field"><span class="sr-only">Search our songs</span><input type="search" id="ws-q" autocomplete="off" placeholder="title or artist" /></label>
    ${songFilters()}
    <div class="why-list" id="ws-list"></div>`;
  $("#ws-q", root).addEventListener("input", paintOurSongs);
  filterSongs(root, (k) => {
    by = k;
    paintOurSongs();
  });
  $("#ws-list", root).addEventListener("click", (e) => {
    const b = e.target.closest("[data-song]");
    if (b) open(b.dataset.song);
  });
  paintOurSongs();
  loadHis();
}

export function paintOurSongs() {
  const el = root && $("#ws-list", root);
  if (!el) return;
  const was = el.contains(document.activeElement) && document.activeElement.dataset.song;
  const list = songs().filter((s) => s.fits(by, $("#ws-q", root).value));
  el.innerHTML = list.length
    ? list.map((s) => `<div class="why-row"><button class="pick-row" data-song="${esc(s.key)}">${rowText(s, { mark: false })}</button>${whyHtml(s.key)}</div>`).join("")
    : `<p class="muted small">Nothing by that name here.</p>`;
  if (was) focusOn(was);
}
const focusOn = (key) => {
  const b = $$("[data-song]", root).find((x) => x.dataset.song === key);
  if (b) b.focus({ preventScroll: true });
};

function open(key) {
  const s = songs().find((x) => x.key === key);
  if (!s) return;
  const sheet = openSheet(
    `<h3 class="sheet-title">A song</h3>
     ${songRow(s.rec ? { rec: s.rec, title: s.title, artist: s.artist, cover: s.cover } : toSong(s))}
     <p class="muted small">added by ${s.by.map((k) => S.p.htmlOf(k === "N" ? S.p.nenaUid : S.p.mazUid)).join(" and ")}</p>
     <div class="why-block" data-why></div>`,
    // The list was drawn again meanwhile: back to the same row.
    { label: s.title, onClose: () => root.isConnected && focusOn(key) },
  );
  mountWhy($("[data-why]", sheet.el), key);
}

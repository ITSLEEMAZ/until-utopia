/* Records → Our songs, for both: his own songs, and why each one is here. No birthday marks, also not
   for him: that's in the admin sheet. For her, to hear and read, but only the ones that are open for her:
   nothing says that there are more. */
import { S } from "../state.js";
import { $, $$, esc, openSheet } from "../ui.js";
import { toSong } from "../playlist.js";
import { ourSongs, songFilters, filterSongs, songRow, rowText } from "../songs.js";
import { whyHtml, mountWhy } from "../whys.js";
import { openedSongs } from "../opened.js";
import { listRecordings } from "../recordings.js";

let root;
let by = "";

let his = []; // for her the opened ones, for him all
let state = "looking"; // "looking", "here" or "missed"
let asking = false;

const songs = () => ourSongs(his).map((s) => ({ ...s, bday: false, note: "" }));

/** Asks again only for what it hasn't asked for today. */
export async function loadHis() {
  // His is a list he can ask for at once: once for each visit is enough.
  if (S.p.isMaz && (asking || state === "here")) return;
  const el = root;
  const user = S.user;
  asking = true;
  let list = his;
  let now = "here";
  try {
    list = await (S.p.isMaz ? listRecordings() : openedSongs());
    if (!list.length && !navigator.onLine) now = "missed";
  } catch (e) {
    console.warn("our songs", e);
    if (!his.length) now = "missed";
  }
  if (el !== root || S.user !== user) return;
  asking = false;
  if (now === state && JSON.stringify(list) === JSON.stringify(his)) return;
  his = list;
  state = now;
  paintOurSongs();
}

export function mountOurSongs(el, back) {
  root = el;
  by = "";
  his = [];
  state = "looking";
  asking = false;
  root.innerHTML = `
    ${back}
    <h1 class="page-title">Our songs</h1>
    <p class="muted">All of them, and why each one is here.</p>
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
  const every = songs();
  const list = every.filter((s) => s.fits(by, $("#ws-q", root).value));
  const none = every.length ? "Nothing by that name here." : { looking: "looking for our songs…", missed: "The songs couldn't load just now. Come back in a moment.", here: "No songs here yet." }[state];
  el.innerHTML = list.length
    ? list.map((s) => `<div class="why-row"><button class="pick-row" data-song="${esc(s.key)}">${rowText(s, { mark: false })}</button>${whyHtml(s.key)}</div>`).join("")
    : `<p class="muted small">${none}</p>`;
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

/* What each of them is called here, and their picture: profiles/{uid}. Each changes
   only their own (state.js reads and saves them). This device remembers the last
   ones, so an old name never flashes by and they're there offline too.
   Until something is saved, NAMES in config.js. */
import { NAMES } from "./config.js";
import { esc, store, $$ } from "./ui.js";
import { isPicture, AVATAR } from "./picture.js";

export const MAX_NAME = 24;
const KEEP = "profiles";

/** Trimmed, one line, without the invisible marks that turn text around. "" = not a name. */
export function cleanName(v) {
  if (typeof v !== "string") return "";
  const t = v
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length <= MAX_NAME && /[\p{L}\p{N}\p{S}\p{P}]/u.test(t) ? t : "";
}

const check = (d) => ({ name: cleanName(d && d.name), avatar: d && isPicture(d.avatar, AVATAR.max) ? d.avatar : "" });
const all = (list) => Object.fromEntries(Object.entries(list || {}).map(([uid, d]) => [uid, check(d)]));

let ids = {};
let saved = all(store.get(KEEP, {}));

/** The name as it was typed: for a field, or for saving. */
export const plainName = (uid) => (saved[uid] && saved[uid].name) || (uid === ids.maz ? NAMES.maz : uid === ids.nena ? NAMES.nena : "someone");
export const avatarOf = (uid) => (saved[uid] && saved[uid].avatar) || "";

/* In a plain sentence, a name in another direction (Arabic) must not turn the rest around. */
const alone = (n) => (/^[\x20-\x7e]*$/.test(n) ? n : `\u2068${n}\u2069`);
const nameHtml = (uid) => `<bdi data-name="${esc(uid)}">${esc(plainName(uid))}</bdi>`;

const first = (n) => {
  const [c] = typeof Intl.Segmenter === "function" ? [...new Intl.Segmenter().segment(n)].map((x) => x.segment) : [...n];
  return (c || "").toUpperCase();
};
/* A long list shows the same picture on every row, so each gets one short address. */
const urls = new Map();
function short(pic) {
  if (!urls.has(pic))
    try {
      const [head, data] = pic.split(",");
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      urls.set(pic, URL.createObjectURL(new Blob([bytes], { type: head.slice(5).split(";")[0] })));
    } catch {
      urls.set(pic, pic);
    }
  return urls.get(pic);
}
const inside = (uid) => {
  const pic = avatarOf(uid) && short(avatarOf(uid));
  return pic ? `<img src="${esc(pic)}" alt="" />` : esc(first(plainName(uid)));
};
/** Their picture, or an initial on paper. Always beside the name, so it's silent for screen readers. */
const faceHtml = (uid, cls = "") => `<span class="face ${cls}" data-face="${esc(uid)}" aria-hidden="true">${inside(uid)}</span>`;
/* A picture that won't show gives way to the initial. */
document.addEventListener(
  "error",
  (e) => {
    const f = e.target.closest && e.target.closest("[data-face]");
    if (f) f.textContent = first(plainName(f.dataset.face));
  },
  true,
);

/** What the database says. `whole`: it's everything there is. True if anything changed. */
export function takeProfiles(list, whole) {
  const next = { ...(whole ? {} : saved), ...all(Object.fromEntries(list.map((d) => [d.id, d]))) };
  if (JSON.stringify(next) === JSON.stringify(saved)) return false;
  saved = next;
  store.set(KEEP, saved);
  // Everything already on screen follows, sheets included.
  $$("[data-name]").forEach((el) => (el.textContent = plainName(el.dataset.name)));
  $$("[data-face]").forEach((el) => (el.innerHTML = inside(el.dataset.face)));
  return true;
}

/** Who's who, from the signed-in uid. `me`, `other`, `nameOf` are for plain text;
    `meHtml`, `otherHtml`, `htmlOf` are ready for a page, and change with the name. */
export function peopleOf(uid, who) {
  ids = who;
  const isMaz = uid === who.maz;
  const isNena = uid === who.nena;
  const otherUid = isMaz ? who.nena : who.maz;
  return {
    uid,
    known: isMaz || isNena,
    isMaz,
    isNena,
    otherUid,
    mazUid: who.maz,
    nenaUid: who.nena,
    get me() {
      return alone(plainName(uid));
    },
    get other() {
      return alone(plainName(otherUid));
    },
    get meHtml() {
      return nameHtml(uid);
    },
    get otherHtml() {
      return nameHtml(otherUid);
    },
    nameOf: (u) => alone(plainName(u)),
    htmlOf: nameHtml,
    face: faceHtml,
  };
}

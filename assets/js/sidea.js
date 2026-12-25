/* Side A, last year's record. It lives in the database, where only the two of them can read it:
     sideA/page     { html, images: [{ id, name }], updatedAt }   the page, as it was made
     sideA/{id}     { data, type }                                one picture each
   A replaced picture gets a new id, so what this phone already has is never asked for again. */
import { db, doc, getDoc, getDocFromCache, getDocFromServer, writeBatch, serverTimestamp, Bytes } from "./fb.js";

const at = (id) => doc(db, "sideA", id);
const soon = (p, ms = 25000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("no answer")), ms))]);

/** The page, or null when it isn't there yet. Throws when it can't be read. */
export async function sideAPage({ server = false } = {}) {
  const snap = await soon((server ? getDocFromServer : getDoc)(at("page")));
  return snap.exists() ? snap.data() : null;
}

/** Its pictures: name → Blob. What's already on the phone comes from there. */
export async function sideAPictures(page) {
  return new Map(
    await Promise.all(
      (page.images || []).map(async ({ id, name }) => {
        const snap = await getDocFromCache(at(id)).catch(() => soon(getDoc(at(id))));
        if (!snap.exists()) throw new Error("missing: " + name);
        const { data, type } = snap.data();
        return [name, new Blob([data.toUint8Array()], { type })];
      }),
    ),
  );
}

const CONFETTI = /https:\/\/cdn\.jsdelivr\.net\/npm\/canvas-confetti[^"']*/g;
/** The page as it was made, except where its pictures and its confetti come from. */
export function sideAHtml(page, picture, confetti) {
  let html = page.html.replace(CONFETTI, confetti);
  for (const { name } of page.images || []) html = html.replaceAll(`img/${name}`, picture(name));
  return html;
}

/* ---------------- Maz only ---------------- */

/** What's in the file made for it, or null when it's another file. */
export function readSideAFile(text) {
  const c = JSON.parse(text);
  if (!c || c.kind !== "b2b-side-a" || typeof c.html !== "string" || !Array.isArray(c.images)) return null;
  const images = c.images.map(({ name, type, data }) => ({ name, type, bytes: Uint8Array.from(atob(data), (x) => x.charCodeAt(0)) }));
  // A document holds a little under 1 MiB.
  if (new Blob([c.html]).size > 900000 || images.some((i) => !/^[\w-]+\.\w+$/.test(i.name) || !/^image\/(png|jpeg|webp)$/.test(i.type) || i.bytes.length > 1000000)) return null;
  return { html: c.html, images };
}

/** All of it or nothing. `old` is the page it takes the place of. */
export async function saveSideA({ html, images }, old) {
  const v = Date.now().toString(36);
  const b = writeBatch(db);
  const list = images.map(({ name, type, bytes }, n) => {
    const id = `${v}-${n}`;
    b.set(at(id), { data: Bytes.fromUint8Array(bytes), type });
    return { id, name };
  });
  b.set(at("page"), { html, images: list, updatedAt: serverTimestamp() });
  for (const { id } of (old && old.images) || []) b.delete(at(id));
  await soon(b.commit(), 90000);
}

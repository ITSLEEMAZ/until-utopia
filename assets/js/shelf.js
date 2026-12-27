/* The songs either of them can pick: Maz's own, all of them.
     settings/main songShelf   [ids], newest first. She can't list his songs, so this is how her pickers know
     recordingNotes uses.shelf  since when it's there; it opens the song for her (see recordings.js)
   Which ones are for her birthday, a letter or a day stays in recordingNotes, which only he can read: on her
   side they look like any other. (Only Maz's phone runs this.) */
import { S, emit } from "./state.js";
import { db, doc, runTransaction } from "./fb.js";
import { store } from "./ui.js";
import { dayKey } from "./time.js";
import { listRecordings, readNote, writeUses, SHELF_USE } from "./recordings.js";

const onShelf = () => true;

const saveIds = (change) =>
  runTransaction(db, async (tx) => {
    const ref = doc(db, "settings", "main");
    const snap = await tx.get(ref);
    const was = (snap.exists() && snap.data().songShelf) || [];
    const next = change(was);
    if (JSON.stringify(was) !== JSON.stringify(next)) tx.set(ref, { songShelf: next }, { mergeFields: ["songShelf"] });
    return next;
  });

let going = null;
let again = false;
/** Puts the shelf right, from his list as it is now. */
export function syncShelf() {
  if (!S.p || !S.p.isMaz) return Promise.resolve();
  if (going) return (again = true), going;
  going = sync()
    .catch((e) => console.warn("shelf", e))
    .finally(() => {
      going = null;
      if (again) (again = false), syncShelf();
    });
  return going;
}
async function sync() {
  const user = S.user;
  const list = await listRecordings();
  if (S.user !== user) return;
  const want = new Set(list.filter(onShelf).map((r) => r.id));
  const off = list.filter((r) => !want.has(r.id));
  // Off the list first, then locked; opened first, then on the list. So she never sees one she can't have.
  if (off.length) await saveIds((ids) => ids.filter((id) => !off.some((r) => r.id === id)));
  const todo = list.filter((r) => want.has(r.id) !== !!(r.uses || {})[SHELF_USE]);
  for (let i = 0; i < todo.length; i += 6)
    await Promise.all(
      todo.slice(i, i + 6).map((r) =>
        runTransaction(db, async (tx) => {
          const note = await readNote(tx, r.id); // it may have changed since
          if (!note) return void want.delete(r.id);
          const on = onShelf(note);
          on ? want.add(r.id) : want.delete(r.id);
          const uses = note.uses || {};
          if (on !== !!uses[SHELF_USE]) writeUses(tx, r.id, uses, on ? { add: { [SHELF_USE]: "now" } } : { remove: [SHELF_USE] });
        }),
      ),
    );
  if (S.user !== user) return;
  const ids = list.map((r) => r.id).filter((id) => want.has(id));
  await saveIds(() => ids);
  if (S.settings) S.settings = { ...S.settings, songShelf: ids };
  store.set("shelf-day", dayKey());
  emit("song");
}
/** Once a day, and whenever there's no shelf yet. */
export const checkShelf = () => {
  if (S.p.isMaz && navigator.onLine && S.settingsKnown && (!(S.settings && S.settings.songShelf) || store.get("shelf-day", "") !== dayKey())) syncShelf();
};

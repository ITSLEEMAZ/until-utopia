/* Firebase setup. Add ?emu on localhost to use the local emulators. */
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  initializeAuth,
  browserLocalPersistence,
  connectAuthEmulator,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  connectFirestoreEmulator,
  terminate,
  clearIndexedDbPersistence,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { UIDS, EMU_UIDS } from "./config.js";
import { peopleOf } from "./names.js";

const local = ["localhost", "127.0.0.1"].includes(location.hostname);
const params = new URLSearchParams(location.search);
let emuFlag = false;
try {
  if (params.has("emu")) sessionStorage.setItem("b2b:emu", "1");
  if (params.has("noemu")) sessionStorage.removeItem("b2b:emu");
  emuFlag = sessionStorage.getItem("b2b:emu") === "1";
} catch {
  emuFlag = params.has("emu");
}
export const EMU = local && emuFlag;

export const configured = EMU || !String(firebaseConfig.apiKey).startsWith("PASTE");

const cfg = EMU
  ? { apiKey: "demo-key", authDomain: "demo-b2b.firebaseapp.com", projectId: "demo-b2b", appId: "demo" }
  : firebaseConfig;

export const app = initializeApp(cfg);
export const auth = initializeAuth(app, { persistence: browserLocalPersistence });

/* A phone with no room left can't keep a copy: Firestore stops for good at the first thing it can't
   write down, and nothing would ever load. Then it goes without one, straight from the server. */
const room = () => {
  const key = "b2b:room";
  try {
    localStorage.setItem(key, "x".repeat(50000));
    return true;
  } catch {
    return false;
  } finally {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
};
let cache;
try {
  cache = room() ? persistentLocalCache({ tabManager: persistentMultipleTabManager() }) : memoryLocalCache();
} catch {
  cache = memoryLocalCache();
}
export const db = initializeFirestore(app, { localCache: cache });

/* The letters saved on this phone go with whoever signs out. When that couldn't be done then (another
   tab was open), it's done here, before anything is read. */
const WIPE = "b2b:wipe";
const mark = (on) => {
  try {
    on ? localStorage.setItem(WIPE, "1") : localStorage.removeItem(WIPE);
  } catch {}
};
const wipe = () => Promise.race([clearIndexedDbPersistence(db), new Promise((_, no) => setTimeout(() => no(new Error("no answer")), 3000))]).then(() => mark(false));
let left = false;
try {
  left = localStorage.getItem(WIPE) === "1";
} catch {}
export const ready = left ? wipe().catch((e) => console.warn("saved copy", e)) : Promise.resolve();
/** After signing out. The page has to be loaded again afterwards. */
export async function forgetSaved() {
  mark(true);
  try {
    await terminate(db);
    await wipe();
  } catch (e) {
    console.warn("saved copy", e);
  }
}

if (EMU) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

const ids = EMU ? EMU_UIDS : UIDS;

/* Who's who, from the signed-in uid. */
export const people = (uid) => peopleOf(uid, ids);

export * from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
export {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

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
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { UIDS, EMU_UIDS, NAMES } from "./config.js";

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

let cache;
try {
  cache = persistentLocalCache({ tabManager: persistentMultipleTabManager() });
} catch {
  cache = memoryLocalCache();
}
export const db = initializeFirestore(app, { localCache: cache });

if (EMU) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

const ids = EMU ? EMU_UIDS : UIDS;

/* Who's who, from the signed-in uid. */
export function people(uid) {
  const isMaz = uid === ids.maz;
  const isNena = uid === ids.nena;
  return {
    uid,
    known: isMaz || isNena,
    isMaz,
    isNena,
    me: isMaz ? NAMES.maz : NAMES.nena,
    otherUid: isMaz ? ids.nena : ids.maz,
    other: isMaz ? NAMES.nena : NAMES.maz,
    nameOf: (u) => (u === ids.maz ? NAMES.maz : u === ids.nena ? NAMES.nena : "someone"),
    mazUid: ids.maz,
    nenaUid: ids.nena,
  };
}

export * from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
export {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

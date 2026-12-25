/* Side B loader. The record's words live in Firestore (birthday/sideB), which
   the rules keep sealed until midnight on her birthday (or Maz's switch). */
import { auth, db, configured, ready, people, onAuthStateChanged, doc, getDoc, collection, getDocs } from "../assets/js/fb.js";
import { readOpened } from "../assets/js/state.js";
import { takeProfiles } from "../assets/js/names.js";
import { PLAYLIST } from "../assets/js/playlist.js";
import { sideAPage, sideAPictures } from "../assets/js/sidea.js";
import { unwrap } from "./unwrap.js";

const app = document.getElementById("app");
const gate = document.getElementById("gate");

function show(html) {
  gate.innerHTML = `<div class="lock-inner">${html}</div>`;
  gate.hidden = false;
}

const sealed = (msg) =>
  show(`
    <div class="vinyl vinyl--small" aria-hidden="true"><div class="vinyl-label"></div></div>
    <p class="eyebrow">Side B · Feb 2027</p>
    <p class="hand">${msg}</p>
    <a class="ghost-link" href="../#/birthday">back to the mailbox →</a>`);

/* Some of last year's pictures are on this record too. They come from the database, like Side A itself;
   until they're here (or when they aren't) their places stay plain. */
let faces;
async function sideA() {
  try {
    faces = faces || sideAPage().then(async (page) => new Map([...(page ? await sideAPictures(page) : [])].map(([name, blob]) => [name, URL.createObjectURL(blob)])));
    const urls = await faces;
    if (urls.has("TVG.png")) document.documentElement.style.setProperty("--side-a-face", `url("${urls.get("TVG.png")}")`);
    app.querySelectorAll("img[data-side-a]").forEach((img) => urls.has(img.dataset.sideA) && (img.src = urls.get(img.dataset.sideA)));
  } catch (e) {
    console.warn("side a", e);
    faces = null;
  }
}

if (!configured) {
  sealed("not connected yet.");
} else {
  await ready;
  let started = false;
  let busy = false;
  let retry;
  const open = async (user) => {
    if (started || busy) return;
    busy = true;
    try {
      await load(user);
    } finally {
      busy = false;
    }
  };
  onAuthStateChanged(auth, open);
  // Sealed or offline: look again by itself, and when she comes back to the page.
  const again = () => {
    clearTimeout(retry);
    retry = setTimeout(() => (document.visibilityState === "visible" ? open(auth.currentUser) : again()), 20000);
  };
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && auth.currentUser && open(auth.currentUser));

  async function load(user) {
    if (!user) return sealed("sign in at the mailbox first.");
    sideA();
    let snap;
    try {
      snap = await readOpened(doc(db, "birthday", "sideB")); // it may have opened while this page was waiting
    } catch (e) {
      again();
      return sealed(e && e.code === "permission-denied" ? "not yet, birthday girl. it opens at midnight 🤍" : "couldn't reach the record. try again in a moment.");
    }
    if (!snap.exists()) return sealed("this record is still being pressed.");
    const content = snap.data();
    let age = null;
    try {
      const s = await getDoc(doc(db, "settings", "main"));
      age = s.exists() ? s.data().birthdayAge ?? null : null;
    } catch {}
    // The name on the wrapping is the one she goes by now.
    try {
      const names = await getDocs(collection(db, "profiles"));
      takeProfiles(names.docs.map((d) => ({ ...d.data(), id: d.id })), !names.metadata.fromCache);
    } catch {}
    const data = content.data || {};
    // Every star the two of them have sent so far lights up the hidden track.
    let sky = 0;
    try {
      const stars = await getDocs(collection(db, "stars"));
      stars.forEach((s) => (sky += s.data().count || 0));
    } catch {}
    window.SIDE_B = { ...data, CONFIG: { ...(data.CONFIG || {}), age: age ?? (data.CONFIG || {}).age ?? null }, SONGS: PLAYLIST, SKY: sky };
    app.innerHTML = (content.html || "").replace(/src="\.\.\/archive\/2025\/img\/([\w.-]+)"/g, 'data-side-a="$1"');
    sideA();
    // The back link sits on its own line now; drop the dot that used to follow it.
    app.querySelectorAll(".cover > .eyebrow").forEach((p) => p.lastChild && p.lastChild.nodeType === 3 && (p.lastChild.data = p.lastChild.data.replace(/^\s*·\s*/, "")));
    // Content uploaded before the rename still carries an old site name on the cover.
    const cover = app.querySelector(".cover .title");
    if (cover && /^(brought\s+2u\s+back|our\s+utopia)$/i.test(cover.textContent.trim())) cover.innerHTML = "Until <em>Utopia</em>";
    started = true;
    let first = false;
    const isNena = people(user.uid).isNena;
    try {
      first = isNena && !localStorage.getItem("b2b-sideb:seen");
    } catch {}
    const play = () => {
      try {
        if (isNena) localStorage.setItem("b2b-sideb:seen", "1");
      } catch {}
      gate.hidden = true;
      app.hidden = false;
      scrollTo(0, 0);
    };
    const wrapped = () => {
      app.hidden = true;
      gate.hidden = false;
      scrollTo(0, 0);
      return unwrap(gate, { age: window.SIDE_B.CONFIG.age, name: isNena ? people(user.uid).me : people(user.uid).other });
    };
    // Candles first: for her the first time, for Maz on every preview.
    const candles = first || !isNena;
    if (candles) await wrapped();
    play();
    window.startSideB(candles);

    const replay = document.createElement("button");
    replay.className = "ghost-link";
    replay.textContent = "light the candles again";
    replay.onclick = () => wrapped().then(play);
    (app.querySelector(".end") || app).appendChild(replay);
  }
}

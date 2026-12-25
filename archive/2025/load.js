/* Side A's door. Signed in: the record, just as it was made. Signed out: the way to the sign-in. */
import { auth, configured, ready, onAuthStateChanged } from "../../assets/js/fb.js";
import { sideAPage, sideAPictures, sideAHtml } from "../../assets/js/sidea.js";

window.sideAReady = true;
const say = (words, { again = false, link = "Back to the mailbox" } = {}) => {
  document.querySelector("#say").innerHTML = `<h1>Side A</h1><p>${words}</p>${again ? "<button>Try again</button><br>" : ""}<a class="${again ? "quiet" : ""}" href="../../">${link}</a>`;
  if (again) document.querySelector("#say button").onclick = open;
};

let busy = false;
let playing = false;
async function open() {
  if (busy || playing) return;
  busy = true;
  document.querySelector("#say p").textContent = "putting the needle down…";
  try {
    const page = await sideAPage();
    if (!page) return say("Side A isn't here yet. It will be soon.");
    const pictures = await sideAPictures(page);
    if (!auth.currentUser) return;
    const urls = new Map([...pictures].map(([name, blob]) => [name, URL.createObjectURL(blob)]));
    const html = sideAHtml(page, (name) => urls.get(name), "../../assets/vendor/confetti-1.6.0.js");
    playing = true;
    // A whole page with its own scripts: it takes the place of this one.
    document.open();
    document.write(html);
    document.close();
  } catch (e) {
    console.warn("side a", e);
    say(navigator.onLine ? "It couldn't load just now." : "It needs a connection this time.", { again: true });
  } finally {
    busy = false;
  }
}

await ready;
if (!configured) say("Not connected yet.");
else
  onAuthStateChanged(auth, (user) => {
    if (user) return open();
    if (playing) return location.reload();
    say("This one is kept inside the mailbox. Sign in there first.", { link: "To the mailbox" });
  });

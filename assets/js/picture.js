/* Turning any chosen picture into a small square one: cut from the middle, drawn
   on paper (so a drawing with a clear background looks right) and saved again as
   JPEG. Only the drawn picture is kept: where and when a photo was taken is not. */
import { $, esc } from "./ui.js";

const PAPER = "#fffaf2";
const JPEG = "data:image/jpeg;base64,";
const cant = () => Object.assign(new Error("This picture can't be read. Try another one, or a screenshot of it."), { code: "picture" });

/** What each kind may weigh, in pixels and bytes. The rules hold the same limits. */
export const COVER = { side: 480, max: 90 * 1024 };
export const AVATAR = { side: 256, max: 40 * 1024 };

const weight = (url) => Math.floor(((url.length - JPEG.length) * 3) / 4);

/** A small JPEG made here, and nothing else (these come from the database). */
export const isPicture = (v, max = COVER.max) => typeof v === "string" && v.startsWith(JPEG) && weight(v) <= max + 3 && /^[A-Za-z0-9+/]+={0,2}$/.test(v.slice(JPEG.length));
/** A cover is one of those, or Spotify's own address. */
export const okCover = (v) => (isPicture(v) || (typeof v === "string" && /^https:\/\/[\w.-]+\/[^\s"'<>]*$/.test(v)) ? v : "");

function load(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const end = (fn, v) => {
      clearTimeout(t);
      URL.revokeObjectURL(url);
      fn(v);
    };
    const t = setTimeout(() => end(no, cant()), 20000);
    img.onload = () => end(img.naturalWidth && img.naturalHeight ? ok : no, img.naturalWidth && img.naturalHeight ? img : cant());
    img.onerror = () => end(no, cant());
    img.src = url;
  });
}

/** A chosen file → a square JPEG as text. Throws with a message to show. */
export async function squarePicture(file, { side, max }) {
  const img = await load(file);
  const cut = Math.min(img.naturalWidth, img.naturalHeight);
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d");
  if (!g) throw cant();
  try {
    for (let size = side; size >= 64; size = Math.round(size * 0.8)) {
      canvas.width = canvas.height = size;
      g.fillStyle = PAPER;
      g.fillRect(0, 0, size, size);
      g.imageSmoothingQuality = "high";
      g.drawImage(img, (img.naturalWidth - cut) / 2, (img.naturalHeight - cut) / 2, cut, cut, 0, 0, size, size);
      for (let q = 0.86; q > 0.45; q -= 0.08) {
        const url = canvas.toDataURL("image/jpeg", q);
        if (isPicture(url, max)) return url;
      }
    }
  } catch (e) {
    console.warn("picture", e);
  } finally {
    canvas.width = canvas.height = 0; // iPhones keep the memory otherwise
  }
  throw cant();
}

/** Choose, change, remove, with a look at how it will be cut.
    `shown()` → what's in the square now, `has()` → is there one to remove,
    `set(url | "")` → keep it (may take its time), `working(true | false)` while it's busy. */
export function mountPicture(el, { shown, has, set, limits, name = "picture", working = () => {} }) {
  let turn = 0;
  let busy = false;
  const paint = (note = "") => {
    working(busy);
    el.innerHTML = `
      <div class="pic-pick">
        <span class="pic-now">${shown()}</span>
        <span class="pic-side">
          <span class="pic-btns">
            <label class="btn btn-quiet pic-file${busy ? " off" : ""}"><input type="file" accept="image/*" class="sr-only" aria-label="${has() ? "Change" : "Choose"} the ${esc(name)}" ${busy ? "disabled" : ""} />${has() ? "Change" : "Choose a picture"}</label>
            ${has() ? `<button type="button" class="link small" data-pic-rm ${busy ? "disabled" : ""}>Remove ${esc(name)}</button>` : ""}
          </span>
          <small class="pic-note" role="status">${esc(note)}</small>
        </span>
      </div>`;
    $("input", el).onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const my = ++turn;
      busy = true;
      paint("one moment…");
      let said = "";
      try {
        const url = await squarePicture(file, limits);
        if (my !== turn || !el.isConnected) return;
        said = (await set(url)) || "";
      } catch (err) {
        if (err.code !== "picture") console.warn("picture", err);
        said = cant().message;
      }
      if (my !== turn) return;
      busy = false;
      paint(said);
    };
    const rm = $("[data-pic-rm]", el);
    if (rm)
      rm.onclick = async () => {
        turn++;
        busy = true;
        paint("one moment…");
        const said = (await set("")) || "";
        busy = false;
        paint(said);
      };
  };
  paint();
  return paint;
}

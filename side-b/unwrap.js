/* The unwrapping: candles to blow out, a wish, then the record.
   Generic on purpose; nothing personal lives in this public file. */
const $$ = (sel, root) => [...root.querySelectorAll(sel)];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const buzz = (ms) => {
  if (!navigator.vibrate || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return;
  try {
    navigator.vibrate(ms);
  } catch {}
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Resolves once the record has been put on. */
export async function unwrap(gate, { age, name }) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Number candles when the age is known, three plain ones when it isn't.
  const marks = Number.isInteger(age) && age > 0 ? [...String(age)] : ["", "", ""];
  gate.innerHTML = `
    <div class="lock-inner wish">
      <p class="eyebrow">happy birthday</p>
      <h1 class="wish-title">Make a wish, <bdi>${esc(name)}</bdi></h1>
      <div class="cake">
        <div class="candles">
          ${marks.map((m) => `<button class="candle${m ? " candle--num" : ""}" aria-label="Blow out a candle"><i class="flame" aria-hidden="true"></i><i class="smoke" aria-hidden="true"></i><span>${m}</span></button>`).join("")}
        </div>
        <div class="cake-top" aria-hidden="true"></div>
        <div class="cake-base" aria-hidden="true"></div>
      </div>
      <p class="hand wish-note" aria-live="polite">tap the flames to blow them out</p>
    </div>`;
  const note = gate.querySelector(".wish-note");
  const candles = $$(".candle", gate);
  await new Promise((resolve) => {
    let lit = candles.length;
    candles.forEach((c) => {
      c.onclick = () => {
        if (c.classList.contains("out")) return;
        c.classList.add("out");
        c.setAttribute("aria-label", "Blown out");
        buzz(15);
        lit--;
        note.textContent = lit ? (lit === 1 ? "one more" : `${lit} more`) : "wish made. keep it a secret.";
        if (!lit) {
          gate.querySelector(".wish").classList.add("dark");
          setTimeout(resolve, calm ? 600 : 2200);
        }
      };
    });
  });

  gate.innerHTML = `
    <div class="lock-inner wish wish-record">
      <p class="eyebrow">and this is yours</p>
      <button class="sleeve" aria-label="Take the record out and play it">
        <span class="sleeve-disc vinyl"><span class="vinyl-label"></span></span>
        <span class="sleeve-front" aria-hidden="true"><b>Side B</b><small>pressed for one person only</small></span>
      </button>
      <p class="hand">tap to put it on</p>
    </div>`;
  const sleeve = gate.querySelector(".sleeve");
  sleeve.focus({ preventScroll: true });
  await new Promise((resolve) => (sleeve.onclick = resolve));
  sleeve.onclick = null;
  buzz(20);
  sleeve.classList.add("out");
  await wait(calm ? 100 : 1100);
}

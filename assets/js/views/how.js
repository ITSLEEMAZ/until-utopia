/* "How this place works": shown once to Nena after the opening, and in Settings. */
import { S } from "../state.js";
import { $, esc, openSheet } from "../ui.js";

const lines = () => [
  "To write a letter, open Letters, then “From you”.",
  "Letters don't need an answer. If one stays with you, press a stamp on it.",
  "A star means “thinking of you”. One tap is enough.",
  `The songs of the day are ${S.p.isNena ? "yours" : S.p.other + "'s"} to pick.`,
  "Someday is for the life we're waiting for. Add to it whenever.",
  "Meanwhile is one page each about your month. Both open together on the 1st.",
  "Quiet days are fine. Nothing here is late.",
];
const TITLE = "How this place works";
const list = () => `<ul class="how">${lines().map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`;

/** The card between the opening seal and Home. */
export function mountHow(el, { onDone }) {
  el.innerHTML = `
    <div class="center-stack opening">
      <div class="card how-card">
        <h1 class="title">${TITLE}</h1>
        ${list()}
        <button class="btn btn-primary btn-block" id="how-in">come in</button>
      </div>
    </div>`;
  $("#how-in", el).onclick = onDone;
}

export const howSheet = () => openSheet(`<h3 class="sheet-title">${TITLE}</h3>${list()}`, { label: TITLE });

/* Sending a star: it rises into the sky they share and stays where it lands. The other one sees it
   arrive the same way, from "since you were last here". Places come from sky.js, so it's the same spot
   on both phones and in Our sky. */
import { S, addStar } from "./state.js";
import { $, esc, openSheet, reduceMotion, buzz, toast, sent, LATER } from "./ui.js";
import { dayKey } from "./time.js";
import { starSpots, joinedDays, metToday, skyBack } from "./sky.js";

const SVG = "http://www.w3.org/2000/svg";
const FLY = 1500;

/** `arrive`: how many of the other's to let in. Without it, one of mine goes up. */
export function starSheet({ arrive = 0, sky = true } = {}) {
  const me = S.p.uid;
  const other = S.p.otherHtml;
  const theirs = arrive > 0;
  const sheet = openSheet(
    `<h3 class="sheet-title">${theirs ? `From ${other}` : `A star for ${other}`}</h3>
     <div class="star-sky"><svg viewBox="0 0 100 140" aria-hidden="true"></svg></div>
     <p class="star-say hand" role="status"></p>
     <div class="row-actions"><button class="btn btn-primary" data-more>${theirs ? "Send one back ✦" : "Another one ✦"}</button>${sky ? `<a class="btn btn-quiet" href="#/sky" data-close>Our sky</a>` : `<button class="btn btn-quiet" data-close>Done</button>`}</div>`,
    { className: "sheet-star", label: theirs ? `Stars from ${S.p.other}` : `A star for ${S.p.other}` },
  );
  const svg = $("svg", sheet.el);
  const words = $(".star-say", sheet.el);
  const say = (html) => (words.innerHTML = html);
  const mine = new Map(); // stars that are up here before the database says so
  /* Everyone's stars, except the ones still on their way. */
  const all = (without = {}) => {
    const list = S.stars.map((s) => ({ ...s, count: Math.max(s.count || 0, mine.get(s.id) || 0) }));
    for (const [id, count] of mine) if (!list.some((s) => s.id === id)) list.push({ id, by: me, day: id.slice(0, 10), count });
    return list.map((s) => ({ ...s, count: s.count - (without[s.id] || 0) })).filter((s) => s.count > 0);
  };
  const circle = (p, by, more = "") => `<circle cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="${p.size.toFixed(2)}" class="${by === S.p.nenaUid ? "star-n" : "star-m"}${more}"/>`;
  const paint = (without) => {
    const list = all(without);
    const lines = joinedDays(list, S.p).map(({ a, b }) => `<line x1="${a.x.toFixed(2)}" y1="${a.y.toFixed(2)}" x2="${b.x.toFixed(2)}" y2="${b.y.toFixed(2)}" class="joined"/>`);
    svg.innerHTML = skyBack() + lines.join("") + list.flatMap((s) => starSpots(s, S.p.nenaUid).map((p) => circle(p, s.by))).join("") + `<g class="flying"></g>`;
  };
  /** One star on its way to its place. */
  const fly = (p, by, wait = 0) =>
    new Promise((ok) => {
      const box = $(".flying", svg);
      const g = document.createElementNS(SVG, "g");
      const land = () => {
        if (!g.isConnected) return ok();
        g.innerHTML = circle(p, by) + `<circle cx="${p.x}" cy="${p.y}" r="2" class="landed${by === S.p.nenaUid ? "" : " by-m"}"/>`;
        ok();
      };
      if (!box) return ok();
      box.append(g);
      if (reduceMotion() || !g.animate) return land();
      g.innerHTML = `<path class="${by === S.p.nenaUid ? "star-n" : "star-m"}" d="M0 -5 L1.2 -1.2 L5 0 L1.2 1.2 L0 5 L-1.2 1.2 L-5 0 L-1.2 -1.2 Z"/>`;
      // Mine rise from below, theirs come down from above.
      const from = by === me ? { x: 50, y: 150 } : { x: 100 - p.x, y: -12 };
      const bend = { x: (from.x + p.x) / 2 + (p.x < 50 ? 14 : -14), y: (from.y + p.y) / 2 };
      const at = ({ x, y }, scale, turn) => `translate(${x}px, ${y}px) rotate(${turn}deg) scale(${scale})`;
      g.style.transform = at(from, 1, 0);
      const a = g.animate([{ transform: at(from, 1.1, 0) }, { transform: at(bend, 1, 110), offset: 0.5 }, { transform: at(p, 0.25, 220) }], { duration: FLY, delay: wait, easing: "cubic-bezier(.3,.1,.3,1)", fill: "both" });
      const end = setTimeout(() => (a.cancel(), (g.style.transform = ""), land()), FLY + wait + 60); // also when the page was hidden
      a.oncancel = () => clearTimeout(end);
    });

  let busy = false;
  const send = async () => {
    if (busy) return;
    busy = true;
    buzz(12);
    const id = `${dayKey()}_${me}`;
    const had = (all().find((s) => s.id === id) || {}).count || 0;
    const metBefore = metToday();
    const going = sent(addStar(1));
    going.catch(() => {});
    mine.set(id, had + 1);
    paint({ [id]: 1 });
    say("");
    const spot = starSpots({ id, by: me, day: dayKey(), count: had + 1 }, S.p.nenaUid).at(-1);
    await fly(spot, me);
    let ok = null;
    try {
      ok = await going;
    } catch {}
    busy = false;
    if (!sheet.el.isConnected) return ok === null && toast("The star didn't go through. Try again.");
    if (ok === null) {
      had ? mine.set(id, had) : mine.delete(id);
      paint();
      return say("It didn't go through. Try again.");
    }
    buzz(8);
    const met = metToday() && !metBefore;
    if (metToday()) paint(); // the line between today's two
    say(!ok ? esc(LATER) : met ? `Your stars met today.` : had ? `${had + 1} from you today. ${other} will see them arrive.` : `It's up there now. ${other} will see it arrive.`);
  };
  const receive = async () => {
    // The newest ones, from the last days they were sent.
    const hers = S.stars.filter((s) => s.by === S.p.otherUid && s.count > 0).sort((a, b) => (a.id < b.id ? 1 : -1));
    const without = {};
    const list = [];
    for (const s of hers) {
      const spots = starSpots(s, S.p.nenaUid);
      while (list.length < Math.min(arrive, 12) && (without[s.id] || 0) < spots.length) {
        without[s.id] = (without[s.id] || 0) + 1;
        list.unshift(spots.at(-without[s.id]));
      }
    }
    paint(without);
    busy = true;
    await Promise.all(list.map((p, i) => fly(p, S.p.otherUid, 500 + i * 450)));
    busy = false;
    if (sheet.el.isConnected) say(`${other} was thinking of you${arrive === 1 ? "" : arrive === 2 ? ", twice" : `, ${arrive} times`}.`);
  };
  $("[data-more]", sheet.el).onclick = (e) => {
    e.currentTarget.textContent = "Another one ✦";
    send();
  };
  theirs ? receive() : send();
}

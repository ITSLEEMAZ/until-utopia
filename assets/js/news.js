/* "Since you were last here": stars, stamps, Someday lines and opened Meanwhile
   pages from the other person. Compared with what this device showed last time;
   nothing about it is stored online, so nobody can see who has read what. */
import { S, emit, readOpened } from "./state.js";
import { db, doc } from "./fb.js";
import { esc, store } from "./ui.js";
import { dayKey, monthKey, prevMonthKey, fmtMonth } from "./time.js";
import { SIDE_C_START } from "./config.js";

const KEY = () => "seen:" + S.user.uid;
let base; // what had been seen when this visit began
let baseFor = null;

const loaded = () => S.lettersLoaded && S.somedayLoaded && S.starsLoaded;
const theirStars = () => S.stars.filter((s) => s.by === S.p.otherUid).reduce((a, s) => a + (s.count || 0), 0);
const theirStamps = (l) => ((l.stamps && l.stamps[S.p.otherUid]) || []).join("");

function snapshot(old) {
  const o = old || { stars: 0, stamps: {}, someday: [], done: [], month: "" };
  const stamps = { ...o.stamps };
  for (const l of S.letters) if (l.from === S.user.uid && theirStamps(l)) stamps[l.id] = theirStamps(l);
  return {
    // never shrinks, so a half-loaded offline copy can't bring old news back
    stars: Math.max(o.stars, theirStars()),
    stamps,
    someday: [...new Set([...o.someday, ...S.someday.map((i) => i.id)])],
    done: [...new Set([...o.done, ...S.someday.filter((i) => i.doneAt).map((i) => i.id)])],
    month: o.month,
  };
}

/** Call when a visit starts (sign-in, or coming back after a while). */
export function startVisit() {
  baseFor = S.user.uid;
  base = store.get(KEY(), null);
}

/** Call when the visit ends: everything on screen now counts as seen. */
export function endVisit() {
  if (!S.user || !loaded()) return;
  store.set(KEY(), snapshot(store.get(KEY(), null)));
}

export function sawMeanwhile() {
  if (!S.user) return;
  const month = prevMonthKey(monthKey());
  const o = store.get(KEY(), null) || base;
  if (o) store.set(KEY(), { ...o, month });
  if (base) base = { ...base, month };
}

/* Did anyone write a page last month? An empty month is no news. A "no" is asked
   again after a minute: right after midnight it can be too early, or offline. */
const pages = { month: "", any: false, at: 0 };
function pagesOpen(month) {
  if (pages.month !== month || (!pages.any && Date.now() - pages.at > 6e4)) {
    Object.assign(pages, { month, any: false, at: Date.now() });
    const one = (uid) =>
      readOpened(doc(db, "meanwhile", `${month}_${uid}`))
        .then((s) => s.exists() && !!(s.data().text || "").trim())
        .catch(() => false);
    Promise.all([one(S.user.uid), one(S.p.otherUid)]).then((got) => {
      if (!got.some(Boolean)) return;
      pages.any = true;
      emit("news");
    });
  }
  return pages.any;
}

export function newsItems() {
  if (!S.user || !loaded()) return [];
  if (baseFor !== S.user.uid) startVisit();
  if (!base) {
    // First visit on this device: start counting from here.
    if (!navigator.onLine) return [];
    base = snapshot(null);
    store.set(KEY(), base);
  }
  const who = S.p.otherHtml; // `html` below is ready for the page
  const out = [];

  const stars = theirStars() - base.stars;
  if (stars > 0) out.push({ icon: "✦", gold: true, stars, html: stars === 1 ? `${who} was thinking of you` : `${who} was thinking of you${stars === 2 ? ", twice" : `, ${stars} times`}` });

  for (const l of S.letters) {
    if (l.from !== S.user.uid) continue;
    const before = base.stamps[l.id] || "";
    const fresh = [...theirStamps(l)].filter((g) => !before.includes(g));
    if (fresh.length) out.push({ icon: fresh.join(" "), letter: l.id, html: `${who} stamped “${esc(l.title || "a letter")}”` });
  }

  const added = S.someday.filter((i) => i.by === S.p.otherUid && !base.someday.includes(i.id));
  if (added.length) out.push({ icon: "✧", href: "#/someday", html: added.length === 1 ? `${who} added “${esc(added[0].text)}” to someday` : `${who} added ${added.length} lines to someday` });
  const done = S.someday.filter((i) => i.doneAt && i.doneBy === S.p.otherUid && !base.done.includes(i.id));
  for (const i of done.slice(0, 2)) out.push({ icon: "✓", href: "#/someday", html: `“${esc(i.text)}” is done` });

  // Both Meanwhile pages opened on the 1st: say so for the first week.
  const last = prevMonthKey(monthKey());
  if (last >= SIDE_C_START.slice(0, 7) && +dayKey().slice(8) <= 7 && base.month !== last && pagesOpen(last))
    out.push({ icon: "◷", href: "#/letters/meanwhile", html: `Your ${fmtMonth(last).split(" ")[0]} pages are open` });

  return out.slice(0, 5);
}

export function newsHtml() {
  const items = newsItems();
  if (!items.length) return "";
  return `<section class="block news" aria-label="Since you were last here">
    <p class="meta">since you were last here</p>
    ${items
      .map((i) => {
        const inner = `<span class="news-icon${i.gold ? " gold" : ""}" aria-hidden="true">${esc(i.icon)}</span><span>${i.html}</span>`;
        return i.stars ? `<button class="news-row" data-stars="${i.stars}">${inner}</button>` : i.letter ? `<button class="news-row" data-letter="${esc(i.letter)}">${inner}</button>` : `<a class="news-row" href="${i.href}">${inner}</a>`;
      })
      .join("")}
  </section>`;
}

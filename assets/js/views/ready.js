/* "Ready for launch", at the top of Maz's admin sheet: what is really there for the first night.
   Everything is asked from the server each time, never taken from this phone's saved copy, and a save
   that is still on its way doesn't count. No answer means "couldn't check", never "ready". */
import { S, toDate, serverNow, launchAt } from "../state.js";
import { $, $$, esc } from "../ui.js";
import { dayKey, addDays, midnightOf, fmtKey, fmtLong } from "../time.js";
import { DEFAULT_LAUNCH, SIDE_C_START } from "../config.js";
import { setSongsOn } from "../daily.js";
import { bellState } from "../push.js";
import { db, doc, collection, getDocFromServer, getDocsFromServer, query, where, documentId } from "../fb.js";

const ENOUGH = 30; // lines in a row
const PATIENCE = 12000;

const soon = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("no answer")), PATIENCE))]);
const sure = (snap) => {
  if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) throw new Error("not on the server yet");
  return snap;
};
/** A document as the server has it, or null when it says there is none. Throws when it can't say. */
const read = async (...path) => {
  const snap = sure(await soon(getDocFromServer(doc(db, ...path))));
  return snap.exists() ? snap.data() : null;
};
const list = async (q) => sure(await soon(getDocsFromServer(q))).docs.map((d) => ({ id: d.id, ...d.data() }));

const yes = (text) => ({ state: "yes", text });
const no = (text) => ({ state: "no", text });
const words = (v) => typeof v === "string" && !!v.trim();
const short = (v, n = 60) => {
  const t = String(v).replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;
};
/** Open for her by the time that day begins? */
const openBy = (t, day) => {
  const d = toDate(t);
  return !!d && d <= midnightOf(day);
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const clock = (d) => {
  const min = Math.round((d - midnightOf(dayKey(d))) / 6e4);
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
};

/* ---------------- the facts ---------------- */

const launchOf = (st) => toDate(st && st.launchAt) || midnightOf(DEFAULT_LAUNCH);
/** The first day that matters: launch day, or today when that has passed. */
const firstDay = (st) => [dayKey(launchOf(st)), dayKey()].sort().at(-1);

/* `ask.settings()` is settings/main, read once for all the rows of one look. */
const ROWS = [
  {
    key: "launch",
    name: "Launch date",
    to: ["ad-settings", "#a-launch"],
    async look(ask) {
      const st = await ask.settings();
      const at = toDate(st && st.launchAt);
      if (!at) return no(`Not saved yet. Until it is, it opens on ${fmtLong(midnightOf(DEFAULT_LAUNCH))} by itself.`);
      const text = `${fmtLong(at)}, ${clock(at)}`;
      if (at <= serverNow()) return no(`It's set to ${text}, so it's open already.`);
      return at.getTime() === midnightOf(DEFAULT_LAUNCH).getTime() ? yes(text) : no(`It's set to ${text}, not ${fmtLong(midnightOf(DEFAULT_LAUNCH))}, 00:00.`);
    },
  },
  {
    key: "birthday",
    name: "Her birthday and age",
    to: ["ad-settings", "#a-bday"],
    async look(ask) {
      const st = await ask.settings();
      const at = toDate(st && st.birthdayAt);
      const age = st && st.birthdayAge;
      if (!at) return no(age ? "The age is there, the date isn't." : "Neither is set.");
      const day = fmtLong(at);
      if (at <= launchOf(st)) return no(`It's set to ${day}, which comes before the launch.`);
      return age ? yes(`${day}, turning ${age}`) : no(`${day}, but no age yet.`);
    },
  },
  {
    key: "hint",
    name: "First weekly hint",
    to: ["ad-hints", "#h-text"],
    async look() {
      const h = await read("teaser", "hint-" + SIDE_C_START);
      if (!h || !words(h.text)) return no(`Nothing for ${fmtKey(SIDE_C_START)} yet.`);
      return openBy(h.unlockAt, SIDE_C_START) ? yes(`“${short(h.text)}”`) : no("It's there, but it opens on the wrong day. Save the hints once more.");
    },
  },
  {
    key: "sideA",
    name: "Side A",
    to: ["ad-sidea", "#sa-file"],
    async look() {
      const page = await read("sideA", "page");
      if (!page || !words(page.html)) return no("Not uploaded yet.");
      return yes(`Here, with ${plural((page.images || []).length, "picture")}`);
    },
  },
  {
    key: "sideB",
    name: "Side B",
    to: ["ad-sideb", "#sb-file"],
    async look(ask) {
      const [st, record, tracks] = await Promise.all([ask.settings(), read("birthday", "sideB"), read("teaser", "tracklist")]);
      if (!record || !words(record.html) || !record.data) return no("Not uploaded yet.");
      if (!tracks || !(tracks.titles || []).length) return no("It's here, but not its track titles. Upload the file again.");
      if (st && st.birthdayUnlocked === true) return no("It's here, but unlocked: she can open it as soon as the mailbox opens.");
      const at = toDate(st && st.birthdayAt);
      if (at && at <= serverNow()) return no("It's here, but the birthday date has passed, so it isn't sealed.");
      return yes(`Here and sealed, ${plural(tracks.titles.length, "track")}`);
    },
  },
  {
    key: "letter",
    name: "A letter for the first night",
    to: "#/letters/out",
    async look(ask) {
      const st = await ask.settings();
      const at = launchOf(st);
      // The same question the Letters page asks, so no index is needed.
      const mine = (await list(collection(db, "letters"))).filter((l) => l.from === S.p.mazUid && l.to === S.p.nenaUid && !l.openedAt);
      const open = mine.filter((l) => l.condition === "now" || (l.condition === "date" && toDate(l.opensAt) && toDate(l.opensAt) <= at));
      if (!open.length) return no(mine.length ? "None she can open that night yet. The others are sealed for later." : "None yet.");
      const bodies = await Promise.all(open.map((l) => read("letters", l.id, "body", "content")));
      const full = open.filter((_, i) => bodies[i] && words(bodies[i].text));
      if (!full.length) return no("The envelope is there, but the letter inside is empty.");
      return yes(full.length === 1 ? `“${short(full[0].title || "a letter")}”` : `${full.length} letters she can open`);
    },
  },
  {
    key: "lines",
    name: "A line a day",
    to: ["ad-lines", "#a-lines"],
    async look(ask) {
      const first = firstDay(await ask.settings());
      const there = new Set((await list(query(collection(db, "lines"), where(documentId(), ">=", first)))).filter((l) => words(l.text) && openBy(l.unlockAt, l.id)).map((l) => l.id));
      let n = 0;
      while (there.has(addDays(first, n))) n++;
      if (!n) return no(`Nothing for ${fmtKey(first)} yet.`);
      const text = `${plural(n, "day")} in a row, ${fmtKey(first)} to ${fmtKey(addDays(first, n - 1))}`;
      return n >= ENOUGH ? yes(text) : no(`${text}. The first empty one is ${fmtKey(addDays(first, n))}.`);
    },
  },
  {
    key: "songs",
    name: "Songs for the two days",
    to: ["ad-songs", "#ds-date"],
    async look(ask) {
      const st = await ask.settings();
      const night = dayKey(launchOf(st));
      const days = [addDays(night, -1), night].filter((d) => d >= dayKey());
      const daily = (st && st.dailySongs) || {};
      const missing = days.filter((d) => !setSongsOn(d, daily).length);
      const names = days.map(fmtKey).join(" and ");
      if (missing.length) return { ...no(`Nothing chosen for ${missing.map(fmtKey).join(" and ")}. One comes up by itself then.`), day: missing[0] };
      // One of his own has its own lock.
      for (const day of days)
        for (const { rec } of setSongsOn(day, daily))
          if (rec) {
            const r = await read("recordings", rec);
            if (!r || r.ready !== true) return { ...no(`One of your songs for ${fmtKey(day)} isn't there any more.`), day };
            if (!openBy(r.availableAt, day)) return { ...no(`One of your songs for ${fmtKey(day)} would still be locked. Choose the songs again.`), day };
          }
      return yes(`Chosen for ${names}`);
    },
  },
  {
    key: "door",
    name: "The note on the door",
    to: ["ad-see", "#dn-text"],
    async look(ask) {
      const st = await ask.settings();
      return st && words(st.doorNote) ? yes(`“${short(st.doorNote)}”`) : no("Nothing there yet.");
    },
  },
  {
    key: "me",
    name: "Your name and picture",
    to: "settings",
    async look() {
      const me = await read("profiles", S.p.mazUid);
      const name = S.p.nameOf(S.p.mazUid);
      return me && words(me.name) && me.avatar ? yes(`${name}, with a picture`) : no(`${name}, without a picture.`);
    },
  },
  {
    key: "bell",
    name: "Notifications",
    to: "bell",
    async look(ask) {
      const st = await ask.settings();
      const b = toDate(st && st.birthdayAt);
      const bell = await bellState({ launchAt: launchOf(st).getTime(), birthdayAt: b ? b.getTime() : null, unlocked: !!st && st.birthdayUnlocked === true });
      if (!bell.set) return { ...no("Not put online yet (step 3 of the launch guide)."), to: null };
      if (!bell.here) return no("Online, and it knows the dates. This device isn't connected.");
      return yes("Online, and this device is connected");
    },
  },
];

/* ---------------- the card ---------------- */

const SAYS = { yes: "ready", no: "not yet", dunno: "couldn't check", wait: "checking…" };
const MARK = { yes: "✓", no: "○", dunno: "?", wait: "·" };
let box = null;
let go = () => {};
let found = new Map(); // key → { state, text, … }
let looks = new Map(); // key → the newest look, so an older answer can't come after it
let at = null; // when the last whole look ended

/** Shown until it has opened. */
const over = () => serverNow() >= launchAt() && dayKey() >= DEFAULT_LAUNCH;

export function mountReady(el, { onGo }) {
  box = el;
  go = onGo;
  found = new Map();
  at = null;
  el.hidden = over();
  if (el.hidden) return;
  el.innerHTML = `
    <p class="small" id="rd-sum" role="status"></p>
    <ul class="rd-list">${ROWS.map((r) => `<li><button class="rd-row" data-ready="${r.key}"></button></li>`).join("")}</ul>
    <p class="muted small" id="rd-when"></p>
    <button class="btn btn-quiet" id="rd-again">Check again</button>`;
  $$("[data-ready]", el).forEach((b) => (b.onclick = () => leadTo(ROWS.find((r) => r.key === b.dataset.ready))));
  $("#rd-again", el).onclick = () => checkReady();
  checkReady();
}

function leadTo(row) {
  const f = found.get(row.key) || {};
  const to = "to" in f ? f.to : row.to;
  if (to) go(to, f);
}

/** Look again: at everything, or only at some rows ("lines", "hint", …) after a save. */
export async function checkReady(...keys) {
  if (!box || !box.isConnected || box.hidden) return;
  if (over()) return void (box.hidden = true);
  const here = box;
  const rows = keys.length ? ROWS.filter((r) => keys.includes(r.key)) : ROWS;
  const look = {};
  let settings;
  const ask = { settings: () => (settings ||= read("settings", "main")) };
  for (const r of rows) {
    looks.set(r.key, look);
    found.set(r.key, { state: "wait", text: "" });
  }
  paint();
  await Promise.all(
    rows.map(async (r) => {
      let f;
      try {
        if (!navigator.onLine) throw new Error("offline");
        f = await r.look(ask);
      } catch (e) {
        console.warn("ready", r.key, e);
        f = { state: "dunno", text: navigator.onLine ? "There was no clear answer." : "There's no connection." };
      }
      if (looks.get(r.key) !== look || box !== here || !here.isConnected) return;
      found.set(r.key, f);
      paint();
    }),
  );
  if (box !== here || !here.isConnected || rows.some((r) => looks.get(r.key) !== look)) return;
  if (!keys.length) at = new Date();
  paint();
}

function paint() {
  for (const r of ROWS) {
    const b = $(`[data-ready="${r.key}"]`, box);
    const f = found.get(r.key) || { state: "wait", text: "" };
    b.dataset.state = f.state;
    const html = `<i aria-hidden="true">${MARK[f.state]}</i><span><b>${esc(r.name)}</b><small><em>${SAYS[f.state]}</em>${f.text ? ` · <bdi>${esc(f.text)}</bdi>` : ""}</small></span>`;
    if (b.dataset.html !== html) b.innerHTML = b.dataset.html = html;
  }
  const count = (s) => ROWS.filter((r) => (found.get(r.key) || {}).state === s).length;
  const [ready, open, dunno, wait] = ["yes", "no", "dunno", "wait"].map(count);
  $("#rd-sum", box).textContent = wait
    ? "Checking…"
    : ready === ROWS.length
      ? "All of it is ready."
      : [`${ready} of ${ROWS.length} ready`, open && `${open} not yet`, dunno && `${dunno} couldn't be checked`].filter(Boolean).join(" · ");
  $("#rd-again", box).disabled = !!wait;
  $("#rd-when", box).textContent = at && !wait ? `Looked at ${clock(at)}. Whether notifications are on for ${S.p.other} shows only on ${S.p.other}'s phone.` : "";
}

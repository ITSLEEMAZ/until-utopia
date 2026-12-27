/* "The days ahead" in Maz's admin sheet: each coming day with its line, songs, letters, hint and
   moments, and one place to change them. What Nena picked for a day that hasn't come is hers: it is
   never asked for or hinted at here. */
import { S, toDate, launchAt, birthdayAt, serverNow } from "../state.js";
import { $, $$, esc, ask, toast, openSheet } from "../ui.js";
import { TZ, CAPSULE_DAY, SIDE_C_START, SHAPES } from "../config.js";
import { dayKey, addDays, midnightOf, fmtKey, fmtMonth, prevMonthKey } from "../time.js";
import { hintDays } from "../teaser.js";
import { listSongOn, setSongsOn } from "../daily.js";
import { nights } from "../shapes.js";
import { saveDays, hintAt, tidy, whyNot } from "../lines.js";
import { db, collection, getDocsFromServer, query, where, documentId } from "../fb.js";
import { pickFor } from "./dailysongs.js";
import { recordingsById } from "./recordings.js";
import { openLetter, writeLetter, letterCondition } from "./letters.js";

const STEP = 14;
const PATIENCE = 12000;
const weekday = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" });
const wholeDay = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric", year: "numeric" });

let box = null;
let on = {}; // { lines(), hints(), hintsBusy(), shapes() } from the admin sheet
let shown = STEP;
let lines = null; // Map(day → text), or null while it isn't known
let hints = null;
let letters = null;
let shapes = null; // only his own: hers are never asked for
let failed = false;
let asked = 0;
let open = null; // the sheet of a day: { day, paint }
const drafts = new Map(); // "line:day" or "hint:day" → what he typed and hasn't saved

/** Something typed here that isn't saved yet? */
export const aheadUnsaved = () => drafts.size > 0;
export const forgetAhead = () => drafts.clear();

export function mountAhead(el, hooks) {
  box = el;
  on = hooks;
  shown = STEP;
  lines = hints = letters = shapes = null;
  failed = false;
  open = null;
  el.innerHTML = `
    <p class="muted small">Tap a day to add or change what's there. If ${S.p.otherHtml} picks songs for a day, you'll see them when it comes.</p>
    <p class="banner" id="ah-note" role="status" hidden></p>
    <div class="ah-list" id="ah-list"></div>
    <div class="row-actions"><button class="btn btn-quiet" id="ah-more">Two more weeks</button></div>
    <label class="field ah-other"><span>Another day</span><input type="date" id="ah-day" /></label>`;
  $("#ah-list", el).addEventListener("click", (e) => {
    const b = e.target.closest("[data-ahead]");
    if (b) openDay(b.dataset.ahead);
  });
  $("#ah-more", el).onclick = () => {
    const first = addDays(dayKey(), shown);
    shown += STEP;
    paint();
    const b = $(`[data-ahead="${first}"]`, box);
    if (b) b.focus({ preventScroll: true });
  };
  const other = $("#ah-day", el);
  other.min = dayKey();
  other.addEventListener("change", () => {
    const day = other.value;
    if (!day || day < dayKey()) return;
    other.value = "";
    openDay(day);
  });
  paint();
  loadAhead();
}

/** Ask the server for the lines, hints and letters. What can't be read is said, never shown as empty. */
export async function loadAhead() {
  if (!box || !box.isConnected) return;
  const id = ++asked;
  const from = dayKey();
  const read = (q) =>
    Promise.race([getDocsFromServer(q), new Promise((_, no) => setTimeout(() => no(new Error("no answer")), PATIENCE))]).then((s) => s.docs.map((d) => ({ id: d.id, ...d.data() })));
  const got = await Promise.allSettled([
    read(query(collection(db, "lines"), where(documentId(), ">=", from))),
    read(query(collection(db, "teaser"), where(documentId(), ">=", "hint-" + from))),
    read(collection(db, "letters")),
    SHAPES ? read(query(collection(db, "shapes"), where("by", "==", S.user.uid))) : [],
  ]);
  if (id !== asked || !box.isConnected) return;
  got.forEach((g) => g.status === "rejected" && console.warn("days ahead", g.reason));
  const [l, h, m, s] = got.map((g) => (g.status === "fulfilled" ? g.value : null));
  lines = l && new Map(l.map((d) => [d.id, d.text || ""]));
  hints = h && new Map(h.filter((d) => d.id.startsWith("hint-")).map((d) => [d.id.slice(5), d.text || ""]));
  letters = m;
  shapes = s && new Map(s.map((d) => [d.day, String(d.text || "")]));
  failed = !l || !h || !m || !s;
  paint();
}

/** What changed elsewhere. */
export function updateAhead(what) {
  if (!box || !box.isConnected) return;
  if (what === "letters" || what === "shapes") return void loadAhead();
  paint();
}

/* ---------------- what a day holds ---------------- */

const launchDay = () => dayKey(launchAt());
const hasLine = (day) => day >= launchDay(); // before that she is on the countdown, which shows none
const hasSky = (day) => SHAPES && (nights().includes(day) || (day === dayKey() && day < launchDay()));
const hintOf = (day) => birthdayAt() && hintDays().includes(day);

function moments(day) {
  const list = [];
  const b = birthdayAt();
  if (day === launchDay()) list.push(serverNow() < launchAt() ? "the mailbox opens" : "the mailbox opened");
  if (b && day === dayKey(b)) list.push(S.settings.birthdayUnlocked === true ? "her birthday" : "her birthday, and Side B opens");
  if (day.endsWith("-01") && day > SIDE_C_START) list.push(`the Meanwhile pages of ${fmtMonth(prevMonthKey(day.slice(0, 7)))} open`);
  if (day === CAPSULE_DAY) list.push("the time capsules open");
  return list;
}

const title = (l) => `“${l.title || "a letter"}”`;
/** Letters that open on a day: his for her, and hers for him (he sees that date on the seal already). */
function lettersOn(day) {
  if (!letters) return [];
  const first = day === launchDay() && serverNow() < launchAt();
  return letters
    .filter((l) => {
      if (l.openedAt) return false;
      const at = l.condition === "date" && toDate(l.opensAt);
      if (at && dayKey(at) === day) return true;
      return first && l.from === S.p.mazUid && (l.condition === "now" || (at && at <= launchAt()));
    })
    .map((l) => ({ l, mine: l.from === S.p.mazUid }));
}

function songsOn(day) {
  const set = setSongsOn(day);
  const name = (s) => {
    if (!s.rec) return s;
    const r = recordingsById().get(s.rec);
    return r ? { ...r.song, rec: s.rec, note: r.name } : { title: "a song of yours", artist: "" };
  };
  return { set: set.length > 0, list: (set.length ? set : [listSongOn(day)].filter(Boolean)).map(name) };
}

/* ---------------- the list ---------------- */

const dayName = (day) => (day === dayKey() ? "today" : weekday.format(midnightOf(day)));

function rowHtml(day) {
  const parts = [];
  const add = (html, cls = "") => parts.push(`<span class="ah-part ${cls}">${html}</span>`);
  for (const m of moments(day)) add(esc(m), "ah-moment");
  if (drafts.has("line:" + day) || drafts.has("hint:" + day)) add("something here isn't saved yet", "ah-none");
  if (hasLine(day)) {
    if (!lines) add(failed ? "the line couldn't be checked" : "…", "ah-none");
    else if (lines.get(day)) add(`<bdi class="ah-line">${esc(lines.get(day))}</bdi>`);
    else add("no line yet", "ah-none");
  }
  if (S.settingsKnown) {
    const { set, list } = songsOn(day);
    if (!list.length) add("no song yet", "ah-none");
    else add(`♪ <bdi>${esc(list[0].title)}</bdi>${list.length > 1 ? ` and ${list.length - 1} more` : ""} <em>${set ? "set by you" : "from the list"}</em>`);
  } else add("♪ the songs couldn't be checked", "ah-none");
  for (const { l, mine } of lettersOn(day)) add(mine ? `✉&#xFE0E; <bdi>${esc(title(l))}</bdi> opens for ${S.p.otherHtml}` : `✉&#xFE0E; a letter from ${S.p.otherHtml} opens`);
  if (hasSky(day)) {
    if (!shapes) add(failed ? "your drawing couldn't be checked" : "…", "ah-none");
    else if (shapes.has(day)) add(`✧ your drawing${shapes.get(day) ? `: <bdi>${esc(shapes.get(day))}</bdi>` : ", without words"}`);
  }
  if (hintOf(day)) {
    if (!hints) add(failed ? "the hint couldn't be checked" : "…", "ah-none");
    else if (hints.get(day)) add(`hint: <bdi>${esc(hints.get(day))}</bdi>`);
    else add("no hint yet", "ah-none");
  }
  return `<button class="ah-row" data-ahead="${day}"><span class="ah-date"><small>${esc(dayName(day))}</small><b>${esc(fmtKey(day))}</b></span><span class="ah-what">${parts.join("")}</span></button>`;
}

function paint() {
  const el = $("#ah-list", box);
  if (!el) return;
  const today = dayKey();
  const had = el.contains(document.activeElement) && document.activeElement.dataset.ahead;
  el.innerHTML = Array.from({ length: shown }, (_, i) => rowHtml(addDays(today, i))).join("");
  if (had) {
    const b = $(`[data-ahead="${had}"]`, el);
    if (b) b.focus({ preventScroll: true });
  }
  const note = $("#ah-note", box);
  note.hidden = !failed;
  if (failed) {
    const what = [!lines && "lines", !hints && "hints", !letters && "letters", !shapes && "drawings"].filter(Boolean);
    note.innerHTML = `The ${what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what.at(-1)}` : what[0]} couldn't be checked just now. <button class="link">Try again</button>`;
    $("button", note).onclick = loadAhead;
  }
  if (open) open.paint();
}

/* ---------------- one day ---------------- */

export function openDay(day) {
  const line = hasLine(day);
  const hint = hintOf(day);
  const s = openSheet(
    `<h3 class="sheet-title">${esc(wholeDay.format(midnightOf(day)))}</h3>
     <p class="muted small" data-moments></p>
     ${line ? textHtml("line", "The line", "you'd have liked the sky tonight") : `<p class="muted small">${S.p.otherHtml} is on the countdown that day. Lines begin on ${esc(fmtKey(launchDay()))}.</p>`}
     ${hint ? textHtml("hint", "The weekly hint", "track 3 is made of every song we added") : ""}
     <h4 class="mini-title">Songs</h4><div data-songs></div>
     <button class="btn btn-quiet" data-pick></button>
     ${hasSky(day) ? `<h4 class="mini-title">In the sky</h4><p class="muted small" data-shape></p><button class="btn btn-quiet" data-sky>Drawings</button>` : ""}
     <h4 class="mini-title">Letters</h4><div data-letters></div>
     ${day > dayKey() ? `<button class="btn btn-quiet" data-write>Write a letter for this day</button>` : ""}`,
    {
      label: fmtKey(day),
      onClose: () => {
        if (open === me) open = null;
        paint();
        const b = $(`[data-ahead="${day}"]`, box);
        if (b) b.focus({ preventScroll: true });
      },
    },
  );
  const el = s.el;
  const texts = [line && mountText(el, "line", day), hint && mountText(el, "hint", day)].filter(Boolean);
  const me = {
    paint() {
      const m = moments(day);
      $("[data-moments]", el).textContent = m.length ? m.map((x, i) => (i ? x : x[0].toUpperCase() + x.slice(1))).join(" · ") : "";
      $("[data-moments]", el).hidden = !m.length;
      texts.forEach((t) => t());
      const pick = $("[data-pick]", el);
      pick.disabled = !S.settingsKnown;
      if (S.settingsKnown) {
        const { set, list } = songsOn(day);
        $("[data-songs]", el).innerHTML = list.map((x) => `<p class="ah-song"><b>${esc(x.title)}</b><small>${esc([x.artist, x.note].filter(Boolean).join(" · "))}</small></p>`).join("") + (set ? "" : `<p class="muted small">${list.length ? "It comes up by itself from the list." : "No song yet."}</p>`);
        pick.textContent = set ? "Change the songs" : "Choose the songs";
      } else {
        $("[data-songs]", el).innerHTML = `<p class="muted small">The songs couldn't be checked just now.</p>`;
        pick.textContent = "Choose the songs";
      }
      const sky = $("[data-shape]", el);
      if (sky) sky.textContent = !shapes ? (failed ? "It couldn't be checked just now." : "…") : shapes.has(day) ? (shapes.get(day) ? `Yours is there: “${shapes.get(day).replace(/\s+/g, " ")}”` : "Yours is there, without words.") : "None from you for that night.";
      const mail = lettersOn(day);
      $("[data-letters]", el).innerHTML = letters
        ? mail.map(({ l, mine }) => (mine ? `<button class="ah-letter" data-letter="${esc(l.id)}"><b>${esc(l.title || "a letter")}</b><small>${esc(letterCondition(l, { forSender: true }))}</small></button>` : `<p class="ah-song"><b>A letter from ${S.p.otherHtml}</b><small>opens for you that day</small></p>`)).join("") || `<p class="muted small">None open that day.</p>`
        : `<p class="muted small">${failed ? "The letters couldn't be checked just now." : "…"}</p>`;
      $$("[data-letter]", el).forEach((b) => (b.onclick = () => openLetter(b.dataset.letter)));
    },
  };
  $("[data-pick]", el).onclick = async () => {
    await pickFor(day);
    paint();
  };
  const toSky = $("[data-sky]", el);
  if (toSky)
    toSky.onclick = () => {
      s.close();
      on.shapes && on.shapes();
    };
  const write = $("[data-write]", el);
  if (write)
    write.onclick = () => {
      writeLetter();
      // The writing sheet, already on "Open on…" with this day.
      const chip = $$('[data-cond="date"]').at(-1);
      if (chip) chip.click();
      const at = $$("#w-date").at(-1);
      if (at) {
        at.value = day;
        at.dispatchEvent(new Event("change"));
      }
    };
  open = me;
  me.paint();
}

/** Anything she would see at once: asked first. */
const seenNow = (detail) => (serverNow() >= launchAt() ? ask("Change today?", { yes: "Change it", detail }) : Promise.resolve(true));

const textHtml = (kind, name, example) => `
  <label class="field"><span>${name}</span><textarea data-text="${kind}" rows="2" placeholder="${esc(example)}"></textarea></label>
  <p class="form-msg" data-msg="${kind}" role="status"></p>
  <div class="row-actions ah-acts"><button class="btn btn-primary" data-save="${kind}">Save the ${kind}</button><button class="btn btn-quiet" data-rm="${kind}">Remove it</button></div>`;

/** A line or a hint. Returns what draws it again; words being typed always stay. */
function mountText(el, kind, day) {
  const key = kind + ":" + day;
  const known = () => (kind === "line" ? lines : hints);
  const field = $(`[data-text="${kind}"]`, el);
  const say = $(`[data-msg="${kind}"]`, el);
  const save = $(`[data-save="${kind}"]`, el);
  const rm = $(`[data-rm="${kind}"]`, el);
  let busy = false;
  let seen; // what it held when he saw it

  const draw = () => {
    const all = known();
    const elsewhere = kind === "hint" && on.hintsBusy && on.hintsBusy();
    if (all && !busy && !drafts.has(key)) {
      seen = all.get(day) || "";
      if (field.value !== seen) field.value = seen;
    }
    if (all && seen === undefined) {
      seen = all.get(day) || "";
      field.value = drafts.get(key);
    }
    field.disabled = busy || !all || elsewhere;
    save.disabled = field.disabled || tidy(field.value) === seen;
    rm.hidden = !all || !seen;
    rm.disabled = field.disabled;
    if (!all) say.textContent = failed ? `The ${kind} couldn't be checked, so it can't be changed yet.` : "";
    else if (elsewhere) say.textContent = "You're changing the hints further down. Save those first.";
    else if (!busy && /can't be changed yet|further down/.test(say.textContent)) say.textContent = "";
  };
  field.addEventListener("input", () => {
    say.textContent = "";
    tidy(field.value) === seen ? drafts.delete(key) : drafts.set(key, field.value);
    save.disabled = tidy(field.value) === seen;
    on.typed && on.typed();
  });

  const put = async (text, done) => {
    if (busy) return;
    if (day === dayKey() && !(await seenNow(`${S.p.other} sees the ${kind} for today right away.`))) return;
    if (day < dayKey()) return void (say.textContent = "That day has passed.");
    busy = true;
    say.textContent = "Saving…";
    draw();
    try {
      await saveDays(new Map([[day, text]]), new Map([[day, seen]]), kind === "line" ? undefined : hintAt);
      drafts.delete(key);
      seen = text;
      const all = known();
      if (all) text ? all.set(day, text) : all.delete(day);
      busy = false;
      say.textContent = "";
      toast(done);
      paint();
      on.typed && on.typed();
      kind === "line" ? on.lines && on.lines() : on.hints && on.hints();
    } catch (e) {
      console.warn("day", e);
      busy = false;
      if (e.changed) {
        seen = e.changed.get(day);
        drafts.set(key, field.value);
        if (known()) known().set(day, seen);
        say.textContent = seen ? `It was changed somewhere else, and now says “${seen}”. Save again to put yours in its place.` : "It was removed somewhere else. Save again to put yours there.";
      } else say.textContent = whyNot(e);
      paint();
    }
  };
  save.onclick = () => {
    const text = tidy(field.value);
    if (!text) return rm.hidden ? field.focus() : rm.click();
    put(text, kind === "line" ? "Line saved" : "Hint saved");
  };
  rm.onclick = async () => {
    if (await ask(`Remove the ${kind} for ${fmtKey(day)}?`, { yes: "Remove", detail: `It says “${seen}”.` })) put("", "Removed");
  };
  return draw;
}

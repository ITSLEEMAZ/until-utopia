/* Maz's admin sheet: daily lines, settings (launch, birthday, unlock switch),
   Side B (her birthday record) and the weekly hints. Rules limit all of this to Maz. */
import { S, toDate, ts, launchAt, serverNow, birthdayOpen } from "../state.js";
import { $, $$, esc, ask, toast } from "../ui.js";
import { dayKey, midnightOf, fmtKey, fmtLong } from "../time.js";
import { DEFAULT_LAUNCH, TZ, SHAPES } from "../config.js";
import { hintDays } from "../teaser.js";
import { saveDays, hintAt, whyNot } from "../lines.js";
import { paintSuggestions } from "../suggestions.js";
import { sideAPage, readSideAFile, saveSideA } from "../sidea.js";
import { mountDoorNote, cleanNote } from "./doornote.js";
import { mountShapes } from "./shapes.js";
import { mountDailySongs, paintDailySongs, songsUnsaved } from "./dailysongs.js";
import { mountReady, checkReady } from "./ready.js";
import { mountAhead, updateAhead, loadAhead, aheadUnsaved, forgetAhead } from "./ahead.js";
import { mountLines, loadLines, linesUnsaved } from "./linelist.js";
import { mountSections, unmountSections, openSection, paintSections, mayLeaveAdmin } from "./sections.js";
import { canInstall } from "../device.js";
import { notificationsSheet } from "../push.js";
import { installSheet } from "./launch.js";
import { db, doc, getDoc, getDocFromServer, setDoc, updateDoc, writeBatch, serverTimestamp } from "../fb.js";

let root;
let ctx = {};
let paintNote = () => {};

export function mount(el, c = {}) {
  root = el;
  ctx = c;
  render();
}
export function unmount() {
  unmountSections();
  forgetAhead();
}
/** Asked by main.js before another screen comes. */
export const mayLeave = mayLeaveAdmin;
export function update(what) {
  if (what === "settings") {
    paintNote();
    paintForm();
    paintSettingsState();
    paintDailySongs();
    checkReady("launch", "birthday", "sideB", "letter", "lines", "songs", "door", "bell");
  }
  if (what === "letters") checkReady("letter");
  if (what === "songs") checkReady("songs");
  if (["settings", "songs", "letters", "daily"].includes(what)) updateAhead(what);
  if (what === "profiles") checkReady("me");
  if (what === "daily") paintDailySongs();
  if (what === "suggestions") paintSuggestions($("#a-suggest", root));
  paintSections();
}

const toLocalInput = (d) => {
  const key = dayKey(d);
  const ms = d - midnightOf(key);
  const h = String(Math.floor(ms / 36e5)).padStart(2, "0");
  const m = String(Math.floor(ms / 6e4) % 60).padStart(2, "0");
  return `${key}T${h}:${m}`;
};
const fromLocalInput = (v) => {
  const [day, time = "00:00"] = v.split("T");
  const [h, m] = time.split(":").map(Number);
  return new Date(midnightOf(day).getTime() + h * 36e5 + m * 6e4);
};

function render() {
  root.innerHTML = `
    <a class="back" href="#/home">← Home</a>
    <h1 class="page-title">Admin sheet</h1>
    <p class="muted small">Only you see this. Times are in ${esc(TZ)}.</p>

    <nav class="ad-bar" id="ad-bar" aria-label="Parts of the admin sheet"></nav>
    <section class="card admin-card" id="ad-ready">
      <h2 class="section-title">Ready for launch</h2>
      <div id="a-ready"></div>
    </section>

    <section class="card admin-card" id="ad-ahead">
      <h2 class="section-title">The days ahead</h2>
      <div id="a-ahead"></div>
    </section>

    <section class="card admin-card" id="ad-settings">
      <h2 class="section-title">Settings</h2>
      <p class="banner" id="a-known" role="status" hidden></p>
      <label class="field"><span>Launch (the mailbox opens)</span><input type="datetime-local" id="a-launch" disabled /></label>
      <label class="field"><span>Her birthday (the record opens at 00:00)</span><input type="date" id="a-bday" disabled /></label>
      <label class="field"><span>The age she's turning</span><input type="number" id="a-age" inputmode="numeric" min="1" max="120" disabled /></label>
      <button class="btn btn-primary" id="a-save" disabled>Save settings</button>
      <div class="switch-row">
        <div><b>Unlock Side B now</b><p class="muted small" id="a-unlock-state"></p></div>
        <button class="btn btn-quiet" id="a-unlock"></button>
      </div>
    </section>

    <section class="card admin-card" id="ad-see">
      <h2 class="section-title">What she sees</h2>
      <p class="muted small">Look at her two screens before launch. Nothing changes on her side.</p>
      <div class="row-actions">
        <button class="btn btn-quiet" data-preview="countdown">The countdown</button>
        <button class="btn btn-quiet" data-preview="opening">The opening</button>
      </div>
      <div id="a-door" class="admin-more"></div>
      ${SHAPES ? `<div class="admin-more"><h3 class="admin-sub">Something in the sky</h3><div id="a-shapes"></div></div>` : ""}
    </section>

    <section class="card admin-card" id="ad-suggest">
      <h2 class="section-title">Her suggestions</h2>
      <p class="muted small">She only ever sees “added ✓”. Tidying one away is just for this device.</p>
      <div id="a-suggest"></div>
    </section>

    <section class="card admin-card" id="ad-songs">
      <h2 class="section-title">Our songs</h2>
      <div id="a-songs"></div>
    </section>

    <section class="card admin-card" id="ad-lines">
      <h2 class="section-title">A line a day</h2>
      <div id="a-lines-in"></div>
    </section>

    <section class="card admin-card" id="ad-sideb">
      <h2 class="section-title">Side B · her birthday record</h2>
      <p class="muted small">Sealed for her until the birthday (or the switch). The record's words live here, never in the repo.</p>
      <p class="banner" id="sb-state">…</p>
      <label class="field"><span>Upload Side B (the side-b-content.json file from the .claude/side-b folder)</span><input type="file" id="sb-file" accept="application/json,.json" /></label>
      <div id="sb-edit" hidden>
        <p class="muted small">Rewrite these in your own words. The ones that are already here are Claude's drafts.</p>
        <label class="field"><span>The letter (track 10)</span><textarea id="sb-letter" class="letter-input" rows="10"></textarea></label>
        <label class="field"><span>Unsent (track 6): one per row, <code>when | message</code>, optionally <code>| song title</code></span><textarea id="sb-unsent" rows="7"></textarea></label>
        <label class="field"><span>Open when… (track 7): blocks split by a row with <code>---</code>. First row <code>when | song title</code>, then the letter</span><textarea id="sb-ow" rows="12"></textarea></label>
        <label class="field"><span>Things I love about you (track 8): one per row</span><textarea id="sb-reasons" rows="8"></textarea></label>
        <p class="form-msg" id="sb-msg" role="alert"></p>
        <button class="btn btn-primary" id="sb-save">Save Side B</button>
        <a class="btn btn-quiet" href="side-b/">Preview Side B</a>
      </div>
    </section>

    <section class="card admin-card" id="ad-sidea">
      <h2 class="section-title">Side A · last year's record</h2>
      <p class="muted small">Only the two of you can open it. ${esc(S.p.other)} finds it on the countdown and in Records.</p>
      <p class="banner" id="sa-state" role="status">…</p>
      <label class="field"><span>Upload Side A (the side-a-content.json file)</span><input type="file" id="sa-file" accept="application/json,.json" disabled /></label>
      <a class="btn btn-quiet" id="sa-see" href="archive/2025/" hidden>Open Side A</a>
    </section>

    <section class="card admin-card" id="ad-hints">
      <h2 class="section-title">Weekly hints (while she waits)</h2>
      <p class="muted small">One hint opens each week at midnight on <span id="h-days"></span>. She sees them under Side B with the tracklist titles.</p>
      <label class="field"><span>One hint per row, in order</span><textarea id="h-text" rows="7" placeholder="track 3 is made of every song we added"></textarea></label>
      <p class="muted small" id="h-preview"></p>
      <button class="btn btn-primary" id="h-save">Save hints</button>
    </section>`;
  paintSettingsState();
  touched = false;
  paintForm();
  for (const id of ["a-launch", "a-bday", "a-age"]) $("#" + id, root).addEventListener("input", () => (touched = true));
  $$("[data-preview]", root).forEach((b) => (b.onclick = async () => (await mayLeaveAdmin()) && dispatchEvent(new CustomEvent("b2b:preview", { detail: b.dataset.preview }))));
  $("#a-save", root).onclick = saveSettings;
  $("#a-unlock", root).onclick = toggleUnlock;
  paintSuggestions($("#a-suggest", root));
  mountDailySongs($("#a-songs", root));
  paintNote = mountDoorNote($("#a-door", root));
  if (SHAPES) mountShapes($("#a-shapes", root), { changed: () => updateAhead("shapes") });
  mountLines($("#a-lines-in", root), () => (loadAhead(), checkReady("lines")));
  setupSideA();
  setupSideB();
  hintsWere = "";
  setupHints();
  mountAhead($("#a-ahead", root), {
    lines: () => (loadLines(), checkReady("lines")),
    hints: () => (setupHints(), checkReady("hint")),
    typed: paintSections,
    shapes: () => go(["ad-see", "#a-shapes"]),
    hintsBusy: () => $("#h-text", root).value !== hintsWere,
  });
  mountReady($("#a-ready", root), { onGo: go });
  $("#ad-ready", root).hidden = $("#a-ready", root).hidden;
  mountSections(root, {
    "ad-ahead": aheadUnsaved,
    "ad-settings": () => touched,
    "ad-see": () => S.settingsKnown && cleanNote($("#dn-text", root).value) !== cleanNote(S.settings && S.settings.doorNote),
    "ad-songs": songsUnsaved,
    "ad-lines": linesUnsaved,
    "ad-sideb": () => !$("#sb-edit", root).hidden && sbForm() !== sbWas,
    "ad-hints": () => $("#h-text", root).value !== hintsWere,
  });
}

/** Where a row of "Ready for launch" leads: a section and its field, a page, or a sheet. */
function go(to, { day } = {}) {
  if (to === "settings") return ctx.settings && ctx.settings();
  if (to === "bell") return canInstall() ? installSheet() : notificationsSheet(() => checkReady("bell"));
  if (typeof to === "string") return void (location.hash = to);
  const [id, field] = to;
  openSection(id);
  if (day && field === "#ds-date") $(field, root).value = day;
  const card = $("#" + id, root);
  const f = $(field, root);
  // In a long section the field itself comes into view, not only the title above it.
  const far = f && f.getBoundingClientRect().bottom - card.getBoundingClientRect().top > innerHeight * 0.8;
  far ? f.scrollIntoView({ block: "center" }) : card.scrollIntoView({ block: "start" });
  if (f && !f.disabled) f.focus({ preventScroll: true });
}

/* The form shows what's saved, and can only be used once that has really arrived: an empty box saved
   by mistake would take her birthday away. Changed on another device: shown, unless he's typing. */
let touched = false;
function paintForm() {
  if (!$("#a-launch", root)) return;
  const st = S.settings || {};
  const note = $("#a-known", root);
  note.hidden = S.settingsKnown && !!S.settings;
  note.textContent = S.settingsKnown ? "Nothing is saved here yet. Save once to begin." : "These haven't loaded yet, so they can't be changed. Check the connection.";
  for (const id of ["a-launch", "a-bday", "a-age", "a-save", "a-unlock"]) $("#" + id, root).disabled = !S.settingsKnown;
  if (!S.settingsKnown || touched) return;
  const bday = toDate(st.birthdayAt);
  $("#a-launch", root).value = toLocalInput(toDate(st.launchAt) || midnightOf(DEFAULT_LAUNCH));
  $("#a-bday", root).value = bday ? dayKey(bday) : "";
  $("#a-age", root).value = st.birthdayAge || "";
}

function paintSettingsState() {
  const on = !!(S.settings && S.settings.birthdayUnlocked);
  const b = $("#a-unlock", root);
  if (!b) return;
  b.textContent = on ? "Lock it again" : "Unlock now";
  $("#a-unlock-state", root).textContent = on ? "Unlocked: she can open it." : "Off: it opens by itself at midnight on her birthday.";
}

async function saveSettings() {
  if (!S.settingsKnown) return;
  if (!navigator.onLine) return toast("No connection right now. Nothing was saved.");
  const lv = $("#a-launch", root).value;
  const bv = $("#a-bday", root).value;
  const age = parseInt($("#a-age", root).value, 10);
  const data = {
    launchAt: ts(lv ? fromLocalInput(lv) : midnightOf(DEFAULT_LAUNCH)),
    birthdayAt: bv ? ts(midnightOf(bv)) : null,
    birthdayAge: Number.isFinite(age) ? age : null,
    ...(S.settings ? {} : { birthdayUnlocked: false }),
  };
  const was = toDate(S.settings && S.settings.launchAt);
  const at = toDate(data.launchAt);
  const now = serverNow();
  const same = (a, b) => (a ? a.getTime() : 0) === (b ? b.getTime() : 0);
  // What changes for her the moment this is saved: said first, all in one question.
  const say = [];
  let title = "Change the dates?";
  let yes = "Change them";
  if (!same(was, at)) {
    const open = !!was && was <= now;
    if (at <= now && !open) {
      title = "Open the mailbox now?";
      yes = "Open it";
      say.push(`${fmtLong(at)} has already come, so it opens for ${S.p.other} right away.`);
    } else if (at > now && open) {
      title = "Close the mailbox again?";
      yes = "Close it";
      say.push(`It's open now. ${S.p.other} sees the countdown again until ${fmtLong(at)}.`);
    } else if (was && at > now) say.push(`${S.p.other}'s countdown goes to ${fmtLong(at)} right away.`);
  }
  const bWas = toDate(S.settings && S.settings.birthdayAt);
  const bAt = toDate(data.birthdayAt);
  if (!same(bWas, bAt)) {
    const unlocked = !!(S.settings && S.settings.birthdayUnlocked);
    const open = !!bWas && bWas <= now;
    if (bAt && bAt <= now && !open && !unlocked) {
      if (!say.length) (title = "Open the birthday record now?"), (yes = "Open it");
      say.push(`Her birthday, ${fmtKey(dayKey(bAt))}, has already come, so ${S.p.other} can open the birthday record right away.`);
    } else if (open && !(bAt && bAt <= now) && !unlocked) {
      if (!say.length) (title = "Close the birthday record again?"), (yes = "Close it");
      say.push(`It's open now, and ${S.p.other} couldn't open it any more.`);
    }
    if (bWas && !bAt) say.push("Without her birthday the record never opens by itself, and the weekly hints get other days.");
    else if (bWas && bAt > now) say.push(`The days to her birthday, and the weeks with a hint, change to ${fmtKey(dayKey(bAt))}.`);
  }
  if (say.length && !(await ask(title, { yes, detail: say }))) return;
  if (!navigator.onLine) return toast("No connection right now. Nothing was saved.");
  try {
    await setDoc(doc(db, "settings", "main"), data, { merge: true });
    touched = false;
    paintSections();
    toast("Settings saved");
  } catch (e) {
    console.warn(e);
    toast("Didn't save. Check the rules are published.");
  }
}

async function toggleUnlock() {
  if (!S.settingsKnown) return;
  // It would wait on this phone and open the record later, by itself.
  if (!navigator.onLine) return toast("No connection right now. Nothing was changed.");
  const on = !!(S.settings && S.settings.birthdayUnlocked);
  const ok = await ask(on ? "Lock the birthday record again?" : "Unlock the birthday record now?", {
    yes: on ? "Lock it" : "Unlock it",
    detail: on ? "It will open by itself at midnight on her birthday." : "She can open it right away.",
  });
  if (!ok) return;
  if (!navigator.onLine) return toast("No connection right now. Nothing was changed.");
  try {
    await setDoc(doc(db, "settings", "main"), { birthdayUnlocked: !on }, { merge: true });
    toast(on ? "Locked again" : "Unlocked");
  } catch {
    toast("Didn't save.");
  }
}

/* ---------------- Side A ---------------- */

let saPage;
async function loadSideA() {
  const st = $("#sa-state", root);
  const file = $("#sa-file", root);
  file.disabled = true;
  try {
    saPage = await sideAPage({ server: true });
  } catch (e) {
    console.warn("side a", e);
    if (!st.isConnected) return;
    st.innerHTML = `Side A couldn't be checked just now. <button class="link">Try again</button>`;
    $("button", st).onclick = loadSideA;
    return;
  }
  if (!st.isConnected) return;
  file.disabled = false;
  const n = saPage ? saPage.images.length : 0;
  st.textContent = saPage ? `Side A is here, with ${n} picture${n === 1 ? "" : "s"} (put in on ${fmtLong(toDate(saPage.updatedAt))}).` : "Not uploaded yet. Until then its page says it isn't here yet.";
  $("#sa-see", root).hidden = !saPage;
}
function setupSideA() {
  loadSideA();
  $("#sa-file", root).onchange = async (e) => {
    const input = e.target;
    const f = input.files && input.files[0];
    if (!f) return;
    let c = null;
    try {
      c = readSideAFile(await f.text());
    } catch {}
    input.value = "";
    if (!c) return toast("That isn't the Side A file.");
    if (!navigator.onLine) return toast("No connection right now. Nothing was saved.");
    const sees = `${S.p.other} can open it right away, from the countdown too.`;
    if (!(await (saPage ? ask("Replace the uploaded Side A?", { yes: "Replace", detail: ["The file takes the place of the one that's here. That can't be undone.", sees] }) : ask("Put Side A in?", { yes: "Put it in", detail: sees })))) return;
    if (!navigator.onLine) return toast("No connection right now. Nothing was saved.");
    input.disabled = true;
    $("#sa-state", root).textContent = "Uploading… Keep this page open.";
    try {
      await saveSideA(c, saPage);
      toast("Side A uploaded");
      checkReady("sideA");
    } catch (err) {
      console.warn("side a", err);
      toast("That didn't work. Look here again in a moment.");
    }
    if (input.isConnected) loadSideA();
  };
}

/* ---------------- Side B contents ---------------- */

const SB = () => doc(db, "birthday", "sideB");
let sbData = null;
let sbKnown = false; // read, or really not there

function unsentToText(list) {
  return (list || []).map((u) => [u.when, u.text, u.song].filter(Boolean).join(" | ")).join("\n");
}
function textToUnsent(t) {
  return t
    .split("\n")
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const [when, text, song] = r.split("|").map((x) => x.trim());
      const o = { when: when || "", text: text || "" };
      if (song) o.song = song;
      return o;
    });
}
function owToText(list) {
  return (list || []).map((o) => `${o.when}${o.song ? " | " + o.song : ""}\n${o.text}`).join("\n---\n");
}
function textToOw(t) {
  return t
    .split(/\n\s*---\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) => {
      const [head, ...rest] = b.split("\n");
      const [when, song] = head.split("|").map((x) => x.trim());
      const o = { when: when || "", text: rest.join("\n").trim() };
      if (song) o.song = song;
      return o;
    });
}

const sbForm = () => JSON.stringify(["sb-letter", "sb-unsent", "sb-ow", "sb-reasons"].map((id) => $("#" + id, root).value));
let sbWas = ""; // the form as it was filled
function paintSideB() {
  const st = $("#sb-state", root);
  if (!st) return;
  $("#sb-file", root).disabled = !sbKnown;
  if (!sbKnown) {
    st.innerHTML = `Side B couldn't be read just now. What's saved is still there. <button class="link">Try again</button>`;
    $("button", st).onclick = loadSideB;
    $("#sb-edit", root).hidden = true;
    return;
  }
  if (!sbData) {
    st.textContent = "Not uploaded yet. Pick the file below to put Side B in the locked part of the database.";
    $("#sb-edit", root).hidden = true;
    return;
  }
  const up = sbData.updatedAt && sbData.updatedAt.toDate ? fmtLong(sbData.updatedAt.toDate()) : "";
  st.textContent = `Side B is uploaded${up ? " (last saved " + up + ")" : ""}. ${(sbData.tracklist || []).length} tracks + a hidden one.`;
  const d = sbData.data || {};
  $("#sb-letter", root).value = d.LETTER || "";
  $("#sb-unsent", root).value = unsentToText(d.UNSENT);
  $("#sb-ow", root).value = owToText(d.OPEN_WHEN);
  $("#sb-reasons", root).value = (d.REASONS || []).join("\n");
  $("#sb-edit", root).hidden = false;
  sbWas = sbForm();
  paintSections();
}

async function loadSideB() {
  sbKnown = false;
  try {
    const snap = await getDoc(SB());
    sbData = snap.exists() ? snap.data() : null;
    sbKnown = true;
  } catch (e) {
    console.warn(e);
  }
  paintSideB();
}
/* Saved from another device since this form was filled? Then this would undo it. */
const sameSaved = (a, b) => JSON.stringify((a && a.updatedAt) || 0) === JSON.stringify((b && b.updatedAt) || 0);

/** Her record is open: what's saved here, she has. */
const sbSeen = () => (birthdayOpen() ? `The record is open, so ${S.p.other} sees this right away.` : "");
async function setupSideB() {
  $("#sb-file", root).disabled = true;
  loadSideB();

  $("#sb-file", root).addEventListener("change", async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    let c;
    try {
      c = JSON.parse(await f.text());
    } catch {
      return toast("That file isn't readable.");
    }
    if (!c || c.kind !== "b2b-side-b" || !c.html || !c.data) return toast("That isn't the Side B file.");
    const no = (words) => {
      e.target.value = "";
      if (words) toast(words);
    };
    const names = serverNow() >= launchAt() ? `The names of its songs show in ${S.p.other}'s Records right away.` : "";
    if (sbData && !(await ask("Replace the uploaded Side B?", { yes: "Replace", detail: ["Your edits to the letter, Unsent, Open when and reasons will be replaced by the file's text. That can't be undone.", sbSeen() || names] }))) return no();
    if (!sbData && (sbSeen() || names) && !(await ask("Put Side B in?", { yes: "Put it in", detail: sbSeen() || names }))) return no();
    // It would wait on this device and go later, by itself.
    if (!navigator.onLine) return no("No connection right now. Nothing was saved.");
    try {
      const b = writeBatch(db);
      b.set(SB(), { html: c.html, data: c.data, tracklist: c.tracklist || [], hiddenTrack: c.hiddenTrack || null, updatedAt: serverTimestamp() });
      b.set(doc(db, "teaser", "tracklist"), { titles: c.tracklist || [], hiddenTrack: !!c.hiddenTrack, unlockAt: ts(new Date(0)) });
      await b.commit();
      const snap = await getDoc(SB());
      sbData = snap.data();
      paintSideB();
      e.target.value = "";
      toast("Side B uploaded");
      checkReady("sideB");
    } catch (err) {
      console.warn(err);
      toast("Didn't upload. Check the rules are published.");
    }
  });

  $("#sb-save", root).onclick = async () => {
    const msg = $("#sb-msg", root);
    const unsent = textToUnsent($("#sb-unsent", root).value);
    const ow = textToOw($("#sb-ow", root).value);
    if (unsent.some((u) => !u.text)) return (msg.textContent = "An Unsent row is missing its message (use  when | message).");
    if (ow.some((o) => !o.text)) return (msg.textContent = "An Open when block is missing its letter.");
    msg.textContent = "";
    if (sbSeen() && sbForm() !== sbWas && !(await ask("Save Side B?", { yes: "Save", detail: sbSeen() }))) return;
    if (!navigator.onLine) return (msg.textContent = "No connection right now. Try again when you're back online.");
    try {
      const now = await getDocFromServer(SB());
      if (!sameSaved(now.exists() ? now.data() : null, sbData) && !(await ask("Save over the newer one?", { yes: "Save this one", detail: "Side B was changed on another device after you opened this page. Reload to see it." }))) return;
      await updateDoc(SB(), {
        "data.LETTER": $("#sb-letter", root).value,
        "data.UNSENT": unsent,
        "data.OPEN_WHEN": ow,
        "data.REASONS": $("#sb-reasons", root)
          .value.split("\n")
          .map((r) => r.trim())
          .filter(Boolean),
        updatedAt: serverTimestamp(),
      });
      const snap = await getDoc(SB());
      sbData = snap.data();
      paintSideB();
      toast("Side B saved");
    } catch (e) {
      console.warn(e);
      toast("Didn't save.");
    }
  };
}

/* ---------------- weekly hints ---------------- */

let hintsWere = ""; // the box as it was filled: anything else isn't saved yet
async function setupHints() {
  const days = hintDays();
  $("#h-days", root).textContent = days.map(fmtKey).join(", ");
  // The box can only be used once the saved ones are in it: they're all written again on saving.
  const box = $("#h-text", root);
  const save = $("#h-save", root);
  box.disabled = save.disabled = true;
  let existing;
  try {
    existing = await Promise.all(days.map((d) => getDoc(doc(db, "teaser", "hint-" + d)).then((s) => (s.exists() ? s.data().text : ""))));
  } catch (e) {
    console.warn("hints", e);
    const note = $("#h-preview", root);
    if (!note) return;
    note.innerHTML = `The hints couldn't load, so they can't be changed yet. <button class="link">Try again</button>`;
    $("button", note).onclick = setupHints;
    return;
  }
  if (!box.isConnected) return;
  box.disabled = save.disabled = false;
  const last = existing.map((t) => !!t).lastIndexOf(true);
  box.value = hintsWere = existing.slice(0, last + 1).join("\n");
  // A row left empty is a week without a hint: the ones after it keep their day.
  const rows = () =>
    $("#h-text", root)
      .value.trimEnd()
      .split("\n")
      .map((r) => r.trim());
  const preview = () => {
    const r = rows();
    const n = r.filter(Boolean).length;
    const none = days.slice(0, r.length).filter((_, i) => !r[i]);
    $("#h-preview", root).textContent = n
      ? r.length > days.length
        ? `${r.length} rows, but only ${days.length} weeks before her birthday. The extra ones won't show.`
        : `${n} hint${n === 1 ? "" : "s"}, up to ${fmtKey(days[r.length - 1])}${none.length ? ` · none on ${none.map(fmtKey).join(", ")}` : ""}`
      : "";
  };
  box.oninput = preview;
  preview();
  $("#h-save", root).onclick = async () => {
    const r = rows().slice(0, days.length);
    const words = box.value;
    const put = () => new Map(days.map((d, i) => [d, r[i] || ""]).filter(([, text], i) => text !== existing[i]));
    const seen = () => new Map(days.map((d, i) => [d, existing[i]]));
    const gone = [...put()].filter(([d, text]) => !text && existing[days.indexOf(d)]).map(([d]) => fmtKey(d));
    const hers = serverNow() >= launchAt() ? [...put().keys()].filter((d) => d <= dayKey()).map(fmtKey) : [];
    const detail = [gone.length && `No hint any more on ${gone.join(", ")}.`, hers.length && `${S.p.other} can read the one for ${hers.join(", ")} already. It changes right away.`].filter(Boolean);
    if (detail.length && !(await ask("Save the hints?", { yes: "Save", detail }))) return;
    save.disabled = true;
    try {
      try {
        await saveDays(put(), seen(), hintAt);
      } catch (e) {
        if (!e.changed) throw e;
        // Written on another device since this box was filled.
        const there = [...e.changed];
        const newer = there.map(([d, text]) => (text ? `${fmtKey(d)}: “${text}”` : `${fmtKey(d)}: nothing`));
        if (!(await ask("Save over the newer ones?", { yes: "Save these", detail: ["These were changed on another device after you opened this page.", ...newer] }))) return;
        for (const [d, text] of there) existing[days.indexOf(d)] = text;
        await saveDays(put(), seen(), hintAt);
      }
      days.forEach((_, i) => (existing[i] = r[i] || ""));
      hintsWere = words;
      paintSections();
      toast("Hints saved");
      loadAhead();
      checkReady("hint");
    } catch (e) {
      console.warn("hints", e);
      toast(e.changed ? "They were changed on another device meanwhile. Try again." : whyNot(e));
    } finally {
      save.disabled = false;
    }
  };
}

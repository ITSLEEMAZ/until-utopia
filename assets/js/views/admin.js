/* Maz's admin sheet: daily lines, settings (launch, birthday, unlock switch),
   Side B (her birthday record) and the weekly hints. Rules limit all of this to Maz. */
import { S, toDate, ts, launchAt } from "../state.js";
import { $, $$, esc, ask, toast } from "../ui.js";
import { dayKey, addDays, midnightOf, fmtKey, fmtLong, monthKey } from "../time.js";
import { DEFAULT_LAUNCH, TZ, RECORDINGS } from "../config.js";
import { hintDays } from "../teaser.js";
import { paintSuggestions } from "../suggestions.js";
import { mountDailySongs, paintDailySongs } from "./dailysongs.js";
import { mountRecordings } from "./recordings.js";
import { db, doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, query, orderBy, documentId, serverTimestamp } from "../fb.js";

let root;

export function mount(el) {
  root = el;
  render();
}
export function update(what) {
  if (what === "settings") {
    paintSettingsState();
    paintDailySongs();
  }
  if (what === "daily") paintDailySongs();
  if (what === "suggestions") paintSuggestions($("#a-suggest", root));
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
  const st = S.settings || {};
  const launch = toDate(st.launchAt) || midnightOf(DEFAULT_LAUNCH);
  const bday = toDate(st.birthdayAt);
  root.innerHTML = `
    <a class="back" href="#/home">← Home</a>
    <h1 class="page-title">Admin sheet</h1>
    <p class="muted small">Only you see this. Times are in ${esc(TZ)}.</p>

    <section class="card admin-card">
      <h2 class="section-title">Settings</h2>
      ${S.settings ? "" : `<p class="banner">settings/main doesn't exist yet. Save once to create it.</p>`}
      <label class="field"><span>Launch (the mailbox opens)</span><input type="datetime-local" id="a-launch" value="${esc(toLocalInput(launch))}" /></label>
      <label class="field"><span>Her birthday (the record opens at 00:00)</span><input type="date" id="a-bday" value="${bday ? esc(dayKey(bday)) : ""}" /></label>
      <label class="field"><span>The age she's turning</span><input type="number" id="a-age" inputmode="numeric" min="1" max="120" value="${esc(st.birthdayAge || "")}" /></label>
      <button class="btn btn-primary" id="a-save">Save settings</button>
      <div class="switch-row">
        <div><b>Unlock Side B now</b><p class="muted small" id="a-unlock-state"></p></div>
        <button class="btn btn-quiet" id="a-unlock"></button>
      </div>
    </section>

    <section class="card admin-card">
      <h2 class="section-title">What she sees</h2>
      <p class="muted small">Look at her two screens before launch. Nothing changes on her side.</p>
      <div class="row-actions">
        <button class="btn btn-quiet" data-preview="countdown">The countdown</button>
        <button class="btn btn-quiet" data-preview="opening">The opening</button>
      </div>
    </section>

    <section class="card admin-card">
      <h2 class="section-title">Her suggestions</h2>
      <p class="muted small">She only ever sees “added ✓”. Tidying one away is just for this device.</p>
      <div id="a-suggest"></div>
    </section>

    <section class="card admin-card">
      <h2 class="section-title">Daily songs</h2>
      <div id="a-songs"></div>
    </section>

    <section class="card admin-card" ${RECORDINGS ? "" : "hidden"}>
      <h2 class="section-title">My recordings</h2>
      <div id="a-recs"></div>
    </section>

    <section class="card admin-card">
      <h2 class="section-title">A line a day</h2>
      <p class="muted small" id="a-cover">…</p>
      <label class="field"><span>First day</span><input type="date" id="a-start" /></label>
      <label class="field"><span>One line per day, one per row</span><textarea id="a-lines" rows="8" placeholder="you'd have liked the sky tonight"></textarea></label>
      <p class="muted small" id="a-preview"></p>
      <button class="btn btn-primary" id="a-lines-save">Save these lines</button>
      <details class="fold"><summary>All lines</summary><div id="a-list" class="admin-list"></div></details>
    </section>

    <section class="card admin-card">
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

    <section class="card admin-card">
      <h2 class="section-title">Weekly hints (while she waits)</h2>
      <p class="muted small">One hint opens each week at midnight on <span id="h-days"></span>. She sees them under Side B with the tracklist titles.</p>
      <label class="field"><span>One hint per row, in order</span><textarea id="h-text" rows="7" placeholder="track 3 is made of every song we added"></textarea></label>
      <p class="muted small" id="h-preview"></p>
      <button class="btn btn-primary" id="h-save">Save hints</button>
    </section>`;
  paintSettingsState();
  $$("[data-preview]", root).forEach((b) => (b.onclick = () => dispatchEvent(new CustomEvent("b2b:preview", { detail: b.dataset.preview }))));
  $("#a-save", root).onclick = saveSettings;
  $("#a-unlock", root).onclick = toggleUnlock;
  paintSuggestions($("#a-suggest", root));
  mountDailySongs($("#a-songs", root));
  if (RECORDINGS) mountRecordings($("#a-recs", root), { changed: paintDailySongs });
  setupLines();
  setupSideB();
  setupHints();
}

function paintSettingsState() {
  const on = !!(S.settings && S.settings.birthdayUnlocked);
  const b = $("#a-unlock", root);
  if (!b) return;
  b.textContent = on ? "Lock it again" : "Unlock now";
  $("#a-unlock-state", root).textContent = on ? "Unlocked: she can open it." : "Off: it opens by itself at midnight on her birthday.";
}

async function saveSettings() {
  const lv = $("#a-launch", root).value;
  const bv = $("#a-bday", root).value;
  const age = parseInt($("#a-age", root).value, 10);
  const data = {
    launchAt: ts(lv ? fromLocalInput(lv) : midnightOf(DEFAULT_LAUNCH)),
    birthdayAt: bv ? ts(midnightOf(bv)) : null,
    birthdayAge: Number.isFinite(age) ? age : null,
    birthdayUnlocked: !!(S.settings && S.settings.birthdayUnlocked),
  };
  try {
    await setDoc(doc(db, "settings", "main"), data, { merge: true });
    toast("Settings saved");
  } catch (e) {
    console.warn(e);
    toast("Didn't save. Check the rules are published.");
  }
}

async function toggleUnlock() {
  const on = !!(S.settings && S.settings.birthdayUnlocked);
  const ok = await ask(on ? "Lock the birthday record again?" : "Unlock the birthday record now?", {
    yes: on ? "Lock it" : "Unlock it",
    detail: on ? "It will open by itself at midnight on her birthday." : "She can open it right away.",
  });
  if (!ok) return;
  try {
    await setDoc(doc(db, "settings", "main"), { birthdayUnlocked: !on }, { merge: true });
    toast(on ? "Locked again" : "Unlocked");
  } catch {
    toast("Didn't save.");
  }
}

/* ---------------- lines ---------------- */

let existing = new Map();

async function loadLines() {
  try {
    const snap = await getDocs(query(collection(db, "lines"), orderBy(documentId())));
    existing = new Map(snap.docs.map((d) => [d.id, d.data().text]));
  } catch (e) {
    console.warn(e);
  }
  const today = dayKey();
  const startDay = today < dayKey(launchAt()) ? dayKey(launchAt()) : today;
  let k = startDay;
  let n = 0;
  while (existing.has(k)) {
    n++;
    k = addDays(k, 1);
  }
  $("#a-cover", root).textContent = n
    ? `${n} day${n === 1 ? "" : "s"} covered in a row from ${fmtKey(startDay)}, through ${fmtKey(addDays(k, -1))}. Next empty day: ${fmtKey(k)}.`
    : `No line yet for ${fmtKey(startDay)}.`;
  const start = $("#a-start", root);
  if (!start.value) start.value = k;
  preview();
  const list = $("#a-list", root);
  list.innerHTML = existing.size
    ? [...existing.entries()]
        .map(
          ([day, text]) => `
        <div class="admin-line" data-day="${day}">
          <small>${esc(fmtKey(day))}${day < today ? " · past" : day === today ? " · today" : ""}</small>
          <span>${esc(text)}</span>
          <span class="admin-line-actions"><button class="link small" data-edit>edit</button><button class="link small" data-del>delete</button></span>
        </div>`,
        )
        .join("")
    : `<p class="muted small">None yet.</p>`;
  $$("[data-edit]", list).forEach(
    (b) =>
      (b.onclick = async () => {
        const day = b.closest("[data-day]").dataset.day;
        const text = prompt(`Line for ${fmtKey(day)}`, existing.get(day) || "");
        if (text === null) return;
        if (!text.trim()) return;
        await setDoc(doc(db, "lines", day), { text: text.trim(), unlockAt: ts(midnightOf(day)) });
        toast("Line saved");
        loadLines();
      }),
  );
  $$("[data-del]", list).forEach(
    (b) =>
      (b.onclick = async () => {
        const day = b.closest("[data-day]").dataset.day;
        if (!(await ask(`Delete the line for ${fmtKey(day)}?`, { yes: "Delete" }))) return;
        await deleteDoc(doc(db, "lines", day));
        loadLines();
      }),
  );
}

function parsed() {
  const start = $("#a-start", root).value;
  const rows = $("#a-lines", root)
    .value.split("\n")
    .map((r) => r.trim())
    .filter(Boolean);
  return start ? rows.map((text, i) => [addDays(start, i), text]) : [];
}

function preview() {
  const p = parsed();
  const over = p.filter(([d]) => existing.has(d)).length;
  $("#a-preview", root).textContent = p.length
    ? `${p.length} line${p.length === 1 ? "" : "s"}: ${fmtKey(p[0][0])} → ${fmtKey(p[p.length - 1][0])}${over ? ` · replaces ${over} existing` : ""}`
    : "";
}

function setupLines() {
  $("#a-lines", root).addEventListener("input", preview);
  $("#a-start", root).addEventListener("input", preview);
  $("#a-lines-save", root).onclick = async () => {
    const p = parsed();
    if (!p.length) return toast("Nothing to save yet.");
    const over = p.filter(([d]) => existing.has(d)).length;
    if (over && !(await ask(`Replace ${over} existing line${over === 1 ? "" : "s"}?`, { yes: "Replace" }))) return;
    try {
      for (let i = 0; i < p.length; i += 400) {
        const b = writeBatch(db);
        for (const [day, text] of p.slice(i, i + 400)) b.set(doc(db, "lines", day), { text, unlockAt: ts(midnightOf(day)) });
        await b.commit();
      }
      $("#a-lines", root).value = "";
      $("#a-start", root).value = "";
      toast(`${p.length} line${p.length === 1 ? "" : "s"} saved`);
      loadLines();
    } catch (e) {
      console.warn(e);
      toast("Didn't save. Check the rules are published.");
    }
  };
  loadLines();
}

/* ---------------- Side B contents ---------------- */

const SB = () => doc(db, "birthday", "sideB");
let sbData = null;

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

function paintSideB() {
  const st = $("#sb-state", root);
  if (!st) return;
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
}

async function setupSideB() {
  try {
    const snap = await getDoc(SB());
    sbData = snap.exists() ? snap.data() : null;
  } catch (e) {
    console.warn(e);
  }
  paintSideB();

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
    if (sbData && !(await ask("Replace the uploaded Side B?", { yes: "Replace", detail: "Your edits to the letter, Unsent, Open when and reasons will be replaced by the file's text." }))) {
      e.target.value = "";
      return;
    }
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
    try {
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

async function setupHints() {
  const days = hintDays();
  $("#h-days", root).textContent = days.map(fmtKey).join(", ");
  const existing = await Promise.all(
    days.map((d) =>
      getDoc(doc(db, "teaser", "hint-" + d))
        .then((s) => (s.exists() ? s.data().text : ""))
        .catch(() => ""),
    ),
  );
  const last = existing.map((t) => !!t).lastIndexOf(true);
  $("#h-text", root).value = existing.slice(0, last + 1).join("\n");
  const rows = () =>
    $("#h-text", root)
      .value.split("\n")
      .map((r) => r.trim());
  const preview = () => {
    const r = rows().filter(Boolean);
    $("#h-preview", root).textContent = r.length
      ? r.length > days.length
        ? `${r.length} hints, but only ${days.length} weeks before her birthday. The extra ones won't show.`
        : `${r.length} hint${r.length === 1 ? "" : "s"}: ${fmtKey(days[0])} → ${fmtKey(days[r.length - 1])}`
      : "";
  };
  $("#h-text", root).addEventListener("input", preview);
  preview();
  $("#h-save", root).onclick = async () => {
    const r = rows().filter(Boolean).slice(0, days.length);
    try {
      const b = writeBatch(db);
      days.forEach((d, i) => {
        const ref = doc(db, "teaser", "hint-" + d);
        if (r[i]) b.set(ref, { text: r[i], unlockAt: ts(midnightOf(d)) });
        else b.delete(ref);
      });
      await b.commit();
      toast("Hints saved");
    } catch (e) {
      console.warn(e);
      toast("Didn't save.");
    }
  };
}

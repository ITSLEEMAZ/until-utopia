/* Days and midnights, always in the couple's time zone (TZ). */
import { TZ } from "./config.js";

const keyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const partsFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

/** "YYYY-MM-DD" for a moment, in TZ. */
export const dayKey = (d = new Date()) => keyFmt.format(d);
export const monthKey = (d = new Date()) => dayKey(d).slice(0, 7);

function parts(d) {
  const o = {};
  for (const p of partsFmt.formatToParts(d)) o[p.type] = +p.value;
  return o;
}

function offsetMs(d) {
  const p = parts(d);
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUTC - Math.floor(d.getTime() / 1000) * 1000;
}

/** The instant of 00:00 in TZ on y-m-d (m = 1..12). */
export function midnight(y, m, d) {
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetMs(new Date(guess));
  const again = guess - offsetMs(new Date(t));
  if (again !== t) t = again;
  return new Date(t);
}

export const midnightOf = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return midnight(y, m, d || 1);
};

/** Add n days to a day key. */
export function addDays(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** First instant of the month after "YYYY-MM". */
export function nextMonthStart(mk) {
  const [y, m] = mk.split("-").map(Number);
  return m === 12 ? midnight(y + 1, 1, 1) : midnight(y, m + 1, 1);
}

export const prevMonthKey = (mk) => {
  const [y, m] = mk.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};
export const nextMonthKey = (mk) => {
  const [y, m] = mk.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

export const hourNow = () => parts(new Date()).hour;

const f = (opts) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...opts });
const shortF = f({ month: "short", day: "numeric" });
const longF = f({ month: "long", day: "numeric", year: "numeric" });
const monthF = f({ month: "long", year: "numeric" });
const monthOnlyF = f({ month: "long" });

export const fmtShort = (d) => shortF.format(d);
export const fmtLong = (d) => longF.format(d);
export const fmtMonth = (mk) => monthF.format(midnightOf(mk + "-01"));
export const fmtMonthOnly = (d) => monthOnlyF.format(d);
export const fmtKey = (key) => shortF.format(midnightOf(key));

/** Friendly "opens Jan 14" / "opens Jan 14, 2028" relative to now. */
export function fmtWhen(d) {
  const sameYear = dayKey(d).slice(0, 4) === dayKey().slice(0, 4);
  return sameYear ? fmtShort(d) : fmtLong(d);
}

/** Split a duration into d/h/m/s. */
export function until(target, now = Date.now()) {
  const ms = Math.max(0, target - now);
  return {
    ms,
    d: Math.floor(ms / 864e5),
    h: Math.floor(ms / 36e5) % 24,
    m: Math.floor(ms / 6e4) % 60,
    s: Math.floor(ms / 1e3) % 60,
  };
}

/** "in 3 days" / "tomorrow" / "tonight at midnight" — calm wording. */
export function inWords(target) {
  const days = Math.round((midnightOf(dayKey(target)) - midnightOf(dayKey())) / 864e5);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

/** Moon phase glyph for a day (0 = new moon). */
export function moon(d = new Date()) {
  const synodic = 29.530588853;
  const ref = Date.UTC(2000, 0, 6, 18, 14);
  const age = ((((d - ref) / 864e5) % synodic) + synodic) % synodic;
  const i = Math.floor((age / synodic) * 8 + 0.5) % 8;
  const names = ["new moon", "waxing crescent", "first quarter", "waxing gibbous", "full moon", "waning gibbous", "last quarter", "waning crescent"];
  const glyphs = ["●", "☽", "◐", "◐", "○", "◑", "◑", "☾"];
  return { glyph: glyphs[i], name: names[i] };
}

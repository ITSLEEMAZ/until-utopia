/* Paper by day, ink at night (by the clock in TZ), with a manual override. */
import { store } from "./ui.js";
import { hourNow } from "./time.js";

export const themePref = () => {
  const p = store.get("theme", "auto");
  return ["auto", "paper", "ink"].includes(p) ? p : "auto";
};

function resolve() {
  const p = themePref();
  if (p !== "auto") return p;
  const h = hourNow();
  return h >= 6 && h < 18 ? "paper" : "ink";
}

export function applyTheme() {
  const t = resolve();
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = t === "ink" ? "#16131f" : "#f6efe4";
}

export function setThemePref(p) {
  store.set("theme", p);
  applyTheme();
}

/* The size of the words. (index.html sets it too, before anything is drawn.) */
export const SIZES = { normal: "Normal", large: "Large", larger: "Larger" };
export const textPref = () => {
  const p = store.get("text", "normal");
  return Object.hasOwn(SIZES, p) ? p : "normal";
};
export function setTextPref(p) {
  store.set("text", p);
  document.documentElement.dataset.text = textPref();
}

export function initTheme() {
  applyTheme();
  setInterval(applyTheme, 60000);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && applyTheme());
}

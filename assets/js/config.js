/* =====================================================================
   Until Utopia — Side C · settings that live in the repo.
   Nothing personal goes here (the repo is public). Letters, lines and
   pages live in Firestore.
   ===================================================================== */

// The couple's time zone. Every "day" and every midnight unlock uses it.
// Asia/Riyadh is UTC+3 all year (no daylight saving). If you ever change it,
// also change TZ_HOURS in firestore.rules (used for Meanwhile reveal dates).
export const TZ = "Asia/Riyadh";

// Usernames become hidden emails: maz -> maz@lnm-utopia.com (mail is never sent).
export const DOMAIN = "lnm-utopia.com";
export const toEmail = (u) => u.trim().toLowerCase() + "@" + DOMAIN;

// User UIDs from Firebase → Authentication → Users.
// (Same two values go into firestore.rules.)
export const UIDS = {
  maz: "VDpEXej1RqOxtYuCRYiHTD7zmoC3",
  nena: "zZH4SgNcroX5UtNXr19dKEYfvTy2",
};

// Test accounts used only with the local emulators (?emu on localhost).
export const EMU_UIDS = {
  maz: "maz-test-uid",
  nena: "nena-test-uid",
};

export const NAMES = { maz: "Maz", nena: "Nena" };

// Fallback when settings/main has no launchAt yet: Jan 1, 2027 00:00 in TZ.
export const DEFAULT_LAUNCH = "2027-01-01";

// The time capsule opens on this day (00:00 in TZ).
export const CAPSULE_DAY = "2027-12-31";

// Side C starts here: used for line history and Meanwhile months.
export const SIDE_C_START = "2027-01-01";

// Notifications (the "bell", see worker/README.md). Empty = the feature stays hidden.
export const PUSH = {
  url: "https://b2b-bell.until-utopia-bell.workers.dev", // the Worker's address, e.g. "https://b2b-bell.<name>.workers.dev"
  key: "BBHNPSfhFslNwnUbqzPeHRGoXAZfTsrFNZ80hmOfs9wOKR9yPxPcuR32F-saGTzrD1TJBTMaTI-48d3FsskfLP0", // the public key printed by worker/keys.mjs
};

// Drawings in the sky. false hides all of it.
export const SHAPES = true;

// Maz's recordings. false hides their buttons; ones already in letters still play.
export const RECORDINGS = true;

// The Spotify playlist among the songs to pick from, and in the days' order. Off: only Maz's own songs.
// (Side B tells the playlist's story and keeps it either way.)
export const SPOTIFY = false;

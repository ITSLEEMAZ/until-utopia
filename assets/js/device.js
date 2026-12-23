/* What this phone is and how the site was opened. */
export const standalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const canInstall = () => isIOS() && !standalone();
/* Opened inside another app (a link in a chat): no Add to Home Screen in there. */
export const insideOtherApp = () => /Instagram|FBAN|FBAV|Snapchat|TikTok|musical_ly|Line\//i.test(navigator.userAgent);

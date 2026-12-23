/* The "first night" postmark: on what was sent, opened or played on the launch
   day. Worked out from the dates, so nothing extra is saved. */
import { launchAt, toDate } from "./state.js";
import { dayKey } from "./time.js";

export const isFirstNight = (key) => key === dayKey(launchAt());

const on = (t) => {
  const d = toDate(t);
  return !!d && isFirstNight(dayKey(d));
};
export const letterFirstNight = (l) => on(l.createdAt) || on(l.openedAt);

export const postmark = (cls = "") => `<span class="postmark ${cls}" role="img" aria-label="first night"><span aria-hidden="true">first<br />night</span></span>`;

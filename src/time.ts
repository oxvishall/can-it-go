import type { LastUsed } from "./types.ts";

export const DAY = 86_400_000;

/** Used within this many days counts as still in use. */
export const RECENT_DAYS = 30;

export const daysAgo = (date: Date, now: Date) =>
  Math.max(0, Math.floor((now.getTime() - date.getTime()) / DAY));

export const isRecent = (used: LastUsed | undefined, now: Date) =>
  used !== undefined && daysAgo(used.date, now) < RECENT_DAYS;

/** "today", "3 days ago", "5 months ago". */
export function ago(date: Date, now: Date): string {
  const d = daysAgo(date, now);
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (d === 0) return "today";
  if (d < 60) return say(d, "day");
  if (d < 730) return say(Math.round(d / 30.4), "month");
  return say(Math.floor(d / 365), "year");
}

/** The most recent of `uses`. */
export function latest(...uses: (LastUsed | undefined)[]): LastUsed | undefined {
  let best: LastUsed | undefined;
  for (const u of uses) if (u && (!best || u.date > best.date)) best = u;
  return best;
}

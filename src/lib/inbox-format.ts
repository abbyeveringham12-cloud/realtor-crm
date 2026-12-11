import { APP_TIME_ZONE } from "@/lib/format";

const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE });
const year = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric" });

/** Gmail's list date: "3:42 PM" today, "Dec 4" this year, "12/4/25" before that. */
export function listDate(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  if (day(d) === day(now)) return d.toLocaleTimeString("en-US", { timeZone: APP_TIME_ZONE, hour: "numeric", minute: "2-digit" });
  if (year(d) === year(now)) return d.toLocaleDateString("en-US", { timeZone: APP_TIME_ZONE, month: "short", day: "numeric" });
  return d.toLocaleDateString("en-US", { timeZone: APP_TIME_ZONE, month: "numeric", day: "numeric", year: "2-digit" });
}

/** Gmail's message date: "Tue, Dec 9, 3:00 PM (2 days ago)". */
export function messageDate(iso: string) {
  const d = new Date(iso);
  const base = d.toLocaleString("en-US", { timeZone: APP_TIME_ZONE, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...(year(d) !== year(new Date()) ? { year: "numeric" } : {}) });
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  const ago = mins < 1 ? "just now" : mins < 60 ? `${mins} minute${mins === 1 ? "" : "s"} ago` : mins < 1440 ? `${Math.round(mins / 60)} hour${Math.round(mins / 60) === 1 ? "" : "s"} ago` : mins < 10080 ? `${Math.round(mins / 1440)} day${Math.round(mins / 1440) === 1 ? "" : "s"} ago` : "";
  return ago ? `${base} (${ago})` : base;
}

/** The "On ... wrote:" line Gmail puts above a quoted reply. */
export function quoteHeader(iso: string, from: string) {
  const d = new Date(iso);
  const when = d.toLocaleString("en-US", { timeZone: APP_TIME_ZONE, weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  return `On ${when.replace(/, (\d{4}),/, ", $1 at")} ${from} wrote:`;
}

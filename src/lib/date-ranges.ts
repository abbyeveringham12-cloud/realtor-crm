import { APP_TIME_ZONE } from "@/lib/format";

/**
 * HubSpot-style date presets ("This month so far", "Last quarter", "Last 30 days"...).
 * Calendar boundaries are worked out in the business's time zone, weeks start on Sunday,
 * and every range is [start, end) with `end` exclusive.
 */
export const DATE_PRESETS = [
  { key: "today", label: "Today", hint: "Today from midnight until now" },
  { key: "yesterday", label: "Yesterday", hint: "The previous calendar day" },
  { key: "this_week", label: "This week", hint: "The current calendar week" },
  { key: "this_week_so_far", label: "This week so far", hint: "The current calendar week up to today" },
  { key: "last_week", label: "Last week", hint: "The previous calendar week" },
  { key: "this_month", label: "This month", hint: "The current calendar month" },
  { key: "this_month_so_far", label: "This month so far", hint: "The current calendar month up to today" },
  { key: "last_month", label: "Last month", hint: "The previous calendar month" },
  { key: "this_quarter", label: "This quarter", hint: "The current quarter" },
  { key: "this_quarter_so_far", label: "This quarter so far", hint: "The current quarter up to today" },
  { key: "last_quarter", label: "Last quarter", hint: "The previous full quarter" },
  { key: "this_year", label: "This year", hint: "The current calendar year" },
  { key: "this_year_so_far", label: "This year so far", hint: "The current calendar year up to today" },
  { key: "last_year", label: "Last year", hint: "The previous calendar year" },
  { key: "last_7", label: "Last 7 days", hint: "The previous 7 days before today" },
  { key: "last_14", label: "Last 14 days", hint: "The previous 14 days before today" },
  { key: "last_30", label: "Last 30 days", hint: "The previous 30 days before today" },
  { key: "last_60", label: "Last 60 days", hint: "The previous 60 days before today" },
  { key: "last_90", label: "Last 90 days", hint: "The previous 90 days before today" },
  { key: "last_180", label: "Last 180 days", hint: "The previous 180 days before today" },
  { key: "last_365", label: "Last 365 days", hint: "The previous 365 days before today" },
  { key: "custom", label: "Custom date range", hint: "Pick a start and end date" },
] as const;

export type DatePresetKey = (typeof DATE_PRESETS)[number]["key"];
export type DateRange = { start: Date; end: Date };

type Ymd = { y: number; m: number; d: number }; // m is 0-based

/** Today's calendar date in the given time zone. */
function todayIn(tz: string, now: Date): Ymd {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { y: get("year"), m: get("month") - 1, d: get("day") };
}

/** Offset of `tz` from UTC at `at`, in ms (e.g. -7h for Mountain Standard Time). */
function tzOffset(tz: string, at: number) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(new Date(at));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(at / 1000) * 1000;
}

/** The instant of local midnight at the start of a calendar date (normalises overflowed days/months). */
export function startOfDay(tz: string, y: number, m: number, d: number) {
  const guess = Date.UTC(y, m, d);
  let t = guess - tzOffset(tz, guess);
  t = guess - tzOffset(tz, t); // second pass handles a DST change near midnight
  return new Date(t);
}

export function resolveDatePreset(
  key: string | undefined,
  opts: { from?: string; to?: string; now?: Date; tz?: string } = {},
): DateRange | null {
  if (!key) return null;
  const tz = opts.tz ?? APP_TIME_ZONE;
  const now = opts.now ?? new Date();
  const { y, m, d } = todayIn(tz, now);
  const day = (dd: number, mm = m, yy = y) => startOfDay(tz, yy, mm, dd);
  const dow = new Date(Date.UTC(y, m, d)).getUTCDay(); // 0 = Sunday
  const q = Math.floor(m / 3) * 3;
  const tomorrow = day(d + 1);

  switch (key) {
    case "today":
      return { start: day(d), end: tomorrow };
    case "yesterday":
      return { start: day(d - 1), end: day(d) };
    case "this_week":
      return { start: day(d - dow), end: day(d - dow + 7) };
    case "this_week_so_far":
      return { start: day(d - dow), end: tomorrow };
    case "last_week":
      return { start: day(d - dow - 7), end: day(d - dow) };
    case "this_month":
      return { start: day(1), end: day(1, m + 1) };
    case "this_month_so_far":
      return { start: day(1), end: tomorrow };
    case "last_month":
      return { start: day(1, m - 1), end: day(1) };
    case "this_quarter":
      return { start: day(1, q), end: day(1, q + 3) };
    case "this_quarter_so_far":
      return { start: day(1, q), end: tomorrow };
    case "last_quarter":
      return { start: day(1, q - 3), end: day(1, q) };
    case "this_year":
      return { start: day(1, 0), end: day(1, 0, y + 1) };
    case "this_year_so_far":
      return { start: day(1, 0), end: tomorrow };
    case "last_year":
      return { start: day(1, 0, y - 1), end: day(1, 0) };
    case "custom": {
      const parse = (s?: string) => {
        const mt = s?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        return mt ? { y: Number(mt[1]), m: Number(mt[2]) - 1, d: Number(mt[3]) } : null;
      };
      const f = parse(opts.from);
      const t = parse(opts.to);
      if (!f && !t) return null;
      return {
        start: f ? startOfDay(tz, f.y, f.m, f.d) : new Date(0),
        end: t ? startOfDay(tz, t.y, t.m, t.d + 1) : tomorrow, // the "to" day is included
      };
    }
    default: {
      const n = key.match(/^last_(\d+)$/);
      if (n) return { start: day(d - Number(n[1])), end: day(d) };
      return null;
    }
  }
}

import { brand } from "@brand";
/**
 * Sequence timing: when the next step may go out. Pure functions (no database), shared by the
 * engine, the editor's preview and the tests.
 */

export type SequenceSettings = {
  timeZone: string;
  /** business = Monday to Friday (delays count business days); every = any day. */
  days: "business" | "every";
  /** Skip statutory holidays (the region set in brand.config.ts). */
  skipHolidays: boolean;
  /** Send window, minutes after midnight local time (540 = 9:00 AM). */
  windowStart: number;
  windowEnd: number;
  /** Auto-stop rules. */
  stopOnReply: boolean;
  stopOnMeeting: boolean;
  stopOnStageChange: boolean;
  stopOnClosed: boolean;
  /** Most steps (emails + texts) this sequence sends per day; null = no limit. Extra ones wait for the next day. */
  dailyLimit: number | null;
  /** Track opens and clicks on sequence emails. */
  track: boolean;
  /** Email the task owner when a sequence task comes due. */
  taskEmails: boolean;
};

export const DEFAULT_SETTINGS: SequenceSettings = {
  timeZone: brand.timeZone,
  days: "business",
  skipHolidays: true,
  windowStart: 9 * 60,
  windowEnd: 17 * 60,
  stopOnReply: true,
  stopOnMeeting: true,
  stopOnStageChange: true,
  stopOnClosed: true,
  dailyLimit: 50,
  track: true,
  taskEmails: true,
};

/** Fill in missing or bad values with the defaults. */
export function readSettings(raw: unknown): SequenceSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bool = (k: keyof SequenceSettings) => (typeof r[k] === "boolean" ? (r[k] as boolean) : (DEFAULT_SETTINGS[k] as boolean));
  const mins = (k: "windowStart" | "windowEnd") => {
    const v = Number(r[k]);
    return Number.isFinite(v) && v >= 0 && v <= 24 * 60 ? Math.round(v) : DEFAULT_SETTINGS[k];
  };
  let windowStart = mins("windowStart");
  let windowEnd = mins("windowEnd");
  if (windowEnd <= windowStart) [windowStart, windowEnd] = [DEFAULT_SETTINGS.windowStart, DEFAULT_SETTINGS.windowEnd];
  const limit = r.dailyLimit === null ? null : Number(r.dailyLimit);
  return {
    timeZone: typeof r.timeZone === "string" && validZone(r.timeZone) ? r.timeZone : DEFAULT_SETTINGS.timeZone,
    days: r.days === "every" ? "every" : "business",
    skipHolidays: bool("skipHolidays"),
    windowStart,
    windowEnd,
    stopOnReply: bool("stopOnReply"),
    stopOnMeeting: bool("stopOnMeeting"),
    stopOnStageChange: bool("stopOnStageChange"),
    stopOnClosed: bool("stopOnClosed"),
    dailyLimit: limit === null ? null : Number.isFinite(limit) && limit >= 1 ? Math.min(Math.round(limit), 500) : DEFAULT_SETTINGS.dailyLimit,
    track: bool("track"),
    taskEmails: bool("taskEmails"),
  };
}

function validZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Dates in a time zone
// ---------------------------------------------------------------------------

type Ymd = { y: number; m: number; d: number };

/** Wall-clock date and minutes-after-midnight of an instant in a time zone. */
export function localParts(at: Date, timeZone: string): Ymd & { minutes: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const y = n("year"), m = n("month"), d = n("day");
  return { y, m, d, minutes: (n("hour") % 24) * 60 + n("minute"), weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

function offset(timeZone: string, at: number) {
  const p = localParts(new Date(at), timeZone);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, 0, p.minutes);
  return asUtc - (at - (at % 60000));
}

/** The instant a local wall-clock time happens (handles daylight saving). */
export function zonedTime(day: Ymd, minutes: number, timeZone: string) {
  const guess = Date.UTC(day.y, day.m - 1, day.d, 0, minutes);
  const o1 = offset(timeZone, guess);
  const t = guess - o1;
  const o2 = offset(timeZone, t);
  return new Date(o2 === o1 ? t : guess - o2);
}

const addDays = (day: Ymd, n: number): Ymd => {
  const t = new Date(Date.UTC(day.y, day.m - 1, day.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
const key = (day: Ymd) => `${day.y}-${String(day.m).padStart(2, "0")}-${String(day.d).padStart(2, "0")}`;
const weekdayOf = (day: Ymd) => new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay();

// ---------------------------------------------------------------------------
// Statutory holidays for brand.holidays: "alberta" (Canada) or "none"
// ---------------------------------------------------------------------------

function nthWeekday(y: number, m: number, weekday: number, n: number): Ymd {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return { y, m, d: 1 + ((weekday - first + 7) % 7) + (n - 1) * 7 };
}

function easter(y: number): Ymd {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return { y, m: month, d: ((h + l - 7 * m + 114) % 31) + 1 };
}

const holidayCache = new Map<number, Map<string, string>>();

/** Holidays for a year, keyed "YYYY-MM-DD" -> name. One that falls on a weekend is also off the next weekday. */
export function holidays(y: number) {
  const hit = holidayCache.get(y);
  if (hit) return hit;
  if (brand.holidays !== "alberta") {
    const none = new Map<string, string>();
    holidayCache.set(y, none);
    return none;
  }
  const may25 = new Date(Date.UTC(y, 4, 25)).getUTCDay();
  const list: [Ymd, string][] = [
    [{ y, m: 1, d: 1 }, "New Year's Day"],
    [nthWeekday(y, 2, 1, 3), "Family Day"],
    [addDays(easter(y), -2), "Good Friday"],
    [{ y, m: 5, d: 25 - (may25 === 1 ? 7 : (may25 + 6) % 7) }, "Victoria Day"],
    [{ y, m: 7, d: 1 }, "Canada Day"],
    [nthWeekday(y, 8, 1, 1), "Heritage Day"],
    [nthWeekday(y, 9, 1, 1), "Labour Day"],
    [nthWeekday(y, 10, 1, 2), "Thanksgiving"],
    [{ y, m: 11, d: 11 }, "Remembrance Day"],
    [{ y, m: 12, d: 25 }, "Christmas Day"],
    [{ y, m: 12, d: 26 }, "Boxing Day"],
  ];
  const out = new Map<string, string>();
  for (const [day, name] of list) {
    out.set(key(day), name);
    // Observed on the next free weekday when it lands on a weekend.
    if (weekdayOf(day) === 0 || weekdayOf(day) === 6) {
      let obs = addDays(day, 1);
      while (weekdayOf(obs) === 0 || weekdayOf(obs) === 6 || out.has(key(obs)) || list.some(([d]) => key(d) === key(obs))) obs = addDays(obs, 1);
      out.set(key(obs), `${name} (observed)`);
    }
  }
  holidayCache.set(y, out);
  return out;
}

export const holidayName = (day: Ymd) => holidays(day.y).get(key(day)) ?? null;

/** Can steps go out on this local date? */
export function isSendDay(day: Ymd, s: Pick<SequenceSettings, "days" | "skipHolidays">) {
  const wd = weekdayOf(day);
  if (s.days === "business" && (wd === 0 || wd === 6)) return false;
  if (s.skipHolidays && holidayName(day)) return false;
  return true;
}

/** The first moment at or after `from` that's inside the send window on a send day. */
export function nextOpenTime(from: Date, s: SequenceSettings): Date {
  const p = localParts(from, s.timeZone);
  let day: Ymd = { y: p.y, m: p.m, d: p.d };
  if (isSendDay(day, s) && p.minutes < s.windowEnd) {
    return p.minutes >= s.windowStart ? from : zonedTime(day, s.windowStart, s.timeZone);
  }
  for (let i = 0; i < 30; i++) {
    day = addDays(day, 1);
    if (isSendDay(day, s)) return zonedTime(day, s.windowStart, s.timeZone);
  }
  return zonedTime(day, s.windowStart, s.timeZone);
}

/**
 * When a step that waits `delayDays` days and `delayHours` hours after `from` goes out. With business
 * days, the days skip weekends (and holidays when that's on). Then it's moved into the send window.
 */
export function stepTime(from: Date, delayDays: number, delayHours: number, s: SequenceSettings): Date {
  let at = from;
  if (delayDays > 0) {
    const p = localParts(from, s.timeZone);
    let day: Ymd = { y: p.y, m: p.m, d: p.d };
    if (s.days === "business" || s.skipHolidays) {
      let left = delayDays;
      while (left > 0) {
        day = addDays(day, 1);
        if (isSendDay(day, s)) left--;
      }
    } else day = addDays(day, delayDays);
    // Same time of day as the previous step, but never earlier than the window opens.
    at = zonedTime(day, Math.max(p.minutes, s.windowStart), s.timeZone);
  }
  if (delayHours > 0) at = new Date(at.getTime() + delayHours * 3600_000);
  return nextOpenTime(at, s);
}

/** Start of the local day containing `at`, as an instant (for daily limits). */
export function startOfLocalDay(at: Date, timeZone: string) {
  const p = localParts(at, timeZone);
  return zonedTime(p, 0, timeZone);
}

/** "9:00 AM" from minutes after midnight. */
export function minutesLabel(min: number) {
  const h = Math.floor(min / 60), m = min % 60;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 || h === 24 ? "AM" : "PM"}`;
}

/** "Wait 2 business days" / "Right away" for a step's delay. */
export function delayLabel(days: number, hours: number, s: Pick<SequenceSettings, "days">, first: boolean) {
  if (!days && !hours) return first ? "Right away (in the next send window)" : "Right after the previous step";
  const parts = [
    days ? `${days} ${s.days === "business" ? "business " : ""}day${days === 1 ? "" : "s"}` : "",
    hours ? `${hours} hour${hours === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return `Wait ${parts.join(" and ")}`;
}

import { brand } from "@brand";
/** Booking page settings, stored on users.booking. Safe to import from client components. */

/** One open window on a weekday, as "HH:MM" wall-clock times in the booking time zone. */
export type BookingWindow = { start: string; end: string };

export type BookingSettings = {
  enabled: boolean;
  /** Public link: /book/<slug> */
  slug: string;
  title: string;
  description: string;
  durationMin: number;
  /** Start times every N minutes (15 = 1:00, 1:15, 1:30...). */
  incrementMin: number;
  /** Free time kept before and after every calendar event. */
  bufferMin: number;
  /** Earliest bookable time is this many hours from now. */
  noticeHours: number;
  /** Latest bookable day is this many days from today. */
  horizonDays: number;
  /** IANA time zone the hours below are in. */
  timeZone: string;
  /** Index 0 = Sunday ... 6 = Saturday. An empty list means closed that day. */
  hours: BookingWindow[][];
  /** Reminder emails to the guest, in minutes before the meeting (1440 = 1 day, 60 = 1 hour). */
  reminders: number[];
  /** Shown at the top of the booking page (Google profile photo, set on Connect). */
  photoUrl?: string | null;
  /** Photo uploaded in Settings (data: URL, small JPEG). Wins over photoUrl. Served at /api/book/<slug>/photo. */
  photoData?: string | null;
  /** Emails (jane@x.com) or whole domains (@x.com) that can't book. Kept on the first link, shared by all links. */
  blockedEmails?: string[];
  /** Paused: the page stays up but shows "not taking bookings right now" and nobody can book. */
  paused?: boolean;
};

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const weekday = [{ start: "09:30", end: "18:30" }];

export const DEFAULT_BOOKING: BookingSettings = {
  enabled: false,
  slug: "intro",
  title: `Introduction to ${brand.name}`,
  description: `A 30-minute video call to learn about your needs and how ${brand.name} can help.`,
  durationMin: 30,
  incrementMin: 15,
  bufferMin: 0,
  noticeHours: 2,
  horizonDays: 28,
  timeZone: brand.timeZone,
  hours: [[], weekday, weekday, weekday, weekday, weekday, []],
  reminders: [1440, 60],
};

export function withDefaults(b: Partial<BookingSettings> | null | undefined): BookingSettings {
  return {
    ...DEFAULT_BOOKING,
    ...(b ?? {}),
    hours: b?.hours?.length === 7 ? b.hours : DEFAULT_BOOKING.hours,
    reminders: Array.isArray(b?.reminders) ? b.reminders : DEFAULT_BOOKING.reminders,
  };
}

export const slugify = (v: string) => v.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");

type LinkOwner = { name?: string | null; booking?: Partial<BookingSettings> | null; bookingLinks?: Partial<BookingSettings>[] | null };

/**
 * Every booking link a user has: the first one (users.booking) then any extra ones (users.booking_links).
 * Extra links share the first link's photo. A user who never saved one gets a first link named after them.
 */
export function bookingLinksOf(u: LinkOwner): BookingSettings[] {
  const first = withDefaults(u.booking ?? { slug: slugify(u.name?.split(/\s+/)[0] ?? "") || DEFAULT_BOOKING.slug });
  const extra = (u.bookingLinks ?? []).map((l) => ({
    ...withDefaults(l),
    photoData: first.photoData ?? null,
    photoUrl: first.photoUrl ?? null,
    blockedEmails: first.blockedEmails ?? [],
  }));
  return [first, ...extra];
}

/**
 * Zone to do the math in. Alberta stopped changing clocks in Nov 2026 and stays on UTC-6, but a
 * server or browser with older time zone data would still put Edmonton at UTC-7 in winter. Only
 * future times are ever booked, so a fixed UTC-6 is right either way.
 */
export function effectiveZone(timeZone: string) {
  return timeZone === "America/Edmonton" ? "Etc/GMT+6" : timeZone;
}

/** Where the booking page and emails load the host photo from (absolute when `origin` is given). */
export function bookingPhotoUrl(s: BookingSettings, origin = "") {
  if (s.photoData) return `${origin}/api/book/${encodeURIComponent(s.slug)}/photo?v=${s.photoData.length}`;
  return s.photoUrl ?? null;
}

/**
 * Turn what was typed in the "Blocked emails" box into a clean list. Accepts one per line (or commas/spaces).
 * "jane@x.com" blocks that address; "@x.com" or "x.com" blocks everyone at that domain.
 */
export function parseBlockedEmails(raw: string): string[] {
  const out = raw
    .split(/[\s,;]+/)
    .map((v) => v.trim().toLowerCase().replace(/^mailto:/, ""))
    .filter(Boolean)
    .map((v) => (v.includes("@") ? v : `@${v}`))
    .filter((v) => /^[^@\s]*@[a-z0-9.-]+\.[a-z]{2,}$/.test(v));
  return [...new Set(out)].slice(0, 500);
}

/** True when this email (or its domain) is on the blocked list. */
export function isEmailBlocked(email: string, blocked: string[] | undefined): boolean {
  if (!blocked?.length) return false;
  const e = email.trim().toLowerCase();
  const domain = e.slice(e.lastIndexOf("@"));
  return blocked.some((b) => (b.startsWith("@") ? domain === b || domain.endsWith(`.${b.slice(1)}`) : e === b));
}


/** Time zones offered on the booking page. The guest's own zone is added if it isn't listed. */
export const COMMON_TIME_ZONES: { id: string; label: string }[] = [
  { id: "America/Vancouver", label: "Pacific Time (Vancouver)" },
  { id: "America/Edmonton", label: "Alberta (Edmonton, Calgary)" },
  { id: "America/Regina", label: "Saskatchewan (Regina)" },
  { id: "America/Winnipeg", label: "Central Time (Winnipeg)" },
  { id: "America/Toronto", label: "Eastern Time (Toronto)" },
  { id: "America/Halifax", label: "Atlantic Time (Halifax)" },
  { id: "America/St_Johns", label: "Newfoundland (St. John's)" },
  { id: "America/Phoenix", label: "Arizona (Phoenix)" },
  { id: "Pacific/Honolulu", label: "Hawaii" },
  { id: "Europe/London", label: "London" },
  { id: "Europe/Paris", label: "Central Europe" },
  { id: "Asia/Dubai", label: "Dubai" },
  { id: "Asia/Manila", label: "Manila" },
  { id: "Australia/Sydney", label: "Sydney" },
];

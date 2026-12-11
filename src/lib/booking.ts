import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { BookingSettings } from "@/lib/booking-settings";
import { bookingLinksOf, effectiveZone } from "@/lib/booking-settings";
import { busyTimes, type Interval } from "@/lib/google-calendar";
import { hasCalendarAccess } from "@/lib/gmail";

const MIN = 60_000;

/** The host whose booking page lives at /book/<slug>, if that link is turned on (any of their links). */
export async function bookingHost(slug: string) {
  const want = slug.toLowerCase();
  const rows = await db
    .select()
    .from(schema.users)
    .where(
      sql`lower(${schema.users.booking}->>'slug') = ${want} or exists (select 1 from jsonb_array_elements(coalesce(${schema.users.bookingLinks}, '[]'::jsonb)) e where lower(e->>'slug') = ${want})`,
    );
  for (const u of rows) {
    const settings = bookingLinksOf(u).find((l) => l.slug.toLowerCase() === want && l.enabled);
    if (settings) return { user: u, settings, ready: hasCalendarAccess(u) };
  }
  return null;
}

/** All turned-on booking pages, paused ones included (for the short /book link). */
export async function enabledBookingLinks() {
  const rows = await db.select().from(schema.users);
  return rows.flatMap((u) => bookingLinksOf(u).filter((l) => l.enabled).map((settings) => ({ user: u, settings })));
}

/** Is this link name used by any booking link (anyone's), other than the one being saved? */
export async function bookingSlugTaken(slug: string, self: { userId: string; index: number }) {
  const rows = await db.select().from(schema.users);
  return rows.some((u) => (u.booking ? bookingLinksOf(u) : []).some((l, i) => l.slug.toLowerCase() === slug && !(u.id === self.userId && i === self.index)));
}

/** Milliseconds the zone is ahead of UTC at this instant. */
function tzOffset(timeZone: string, at: number) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - (at - (at % 1000));
}

/** The instant a wall-clock time in a time zone happens (handles daylight saving changes). */
export function zonedToUtc(y: number, m: number, d: number, minutes: number, timeZone: string) {
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  const o1 = tzOffset(timeZone, guess);
  const t = guess - o1;
  const o2 = tzOffset(timeZone, t);
  return o2 === o1 ? t : guess - o2;
}

/** Today's date (y, m, d) in a time zone. */
function todayIn(timeZone: string, now: number) {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(now))
    .split("-")
    .map(Number);
  return { y: y!, m: m!, d: d! };
}

const toMinutes = (hhmm: string) => {
  const [h, mm] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (mm ?? 0);
};

/** Candidate start times (epoch ms) from the weekly hours, before checking the calendar. */
export function candidateSlots(s: BookingSettings, now = Date.now()) {
  const out: number[] = [];
  const earliest = now + s.noticeHours * 60 * MIN;
  const zone = effectiveZone(s.timeZone);
  const t = todayIn(zone, now);
  for (let i = 0; i <= s.horizonDays; i++) {
    const day = new Date(Date.UTC(t.y, t.m - 1, t.d + i));
    const [y, m, d] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()];
    for (const w of s.hours[day.getUTCDay()] ?? []) {
      const open = toMinutes(w.start);
      const close = toMinutes(w.end);
      for (let start = open; start + s.durationMin <= close; start += s.incrementMin) {
        const at = zonedToUtc(y, m, d, start, zone);
        if (at >= earliest) out.push(at);
      }
    }
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/** Drop starts that overlap anything on the calendar (with the buffer on both sides). */
export function freeSlots(s: BookingSettings, candidates: number[], busy: Interval[]) {
  const len = s.durationMin * MIN;
  const buf = s.bufferMin * MIN;
  return candidates.filter((start) => !busy.some((b) => b.start - buf < start + len && b.end + buf > start));
}

/** Open start times for the booking page, checked against the host's Google Calendar. */
export async function openSlots(host: NonNullable<Awaited<ReturnType<typeof bookingHost>>>) {
  const s = host.settings;
  const candidates = candidateSlots(s);
  if (!candidates.length) return [];
  const busy = await busyTimes(
    host.user,
    "primary",
    new Date(candidates[0]! - s.bufferMin * MIN),
    new Date(candidates[candidates.length - 1]! + (s.durationMin + s.bufferMin) * MIN),
  );
  return freeSlots(s, candidates, busy);
}

/** Is this exact start still free? Checked again right before booking. */
export async function isSlotOpen(host: NonNullable<Awaited<ReturnType<typeof bookingHost>>>, start: number) {
  const s = host.settings;
  if (!candidateSlots(s).includes(start)) return false;
  const busy = await busyTimes(host.user, "primary", new Date(start - s.bufferMin * MIN), new Date(start + (s.durationMin + s.bufferMin) * MIN));
  return freeSlots(s, [start], busy).length === 1;
}

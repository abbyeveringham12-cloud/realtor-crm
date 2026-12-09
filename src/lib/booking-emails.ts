import { brand } from "@brand";
import { and, eq, gt, isNotNull, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { User } from "@/db/schema";
import { bookingLinksOf, bookingPhotoUrl, effectiveZone, withDefaults } from "@/lib/booking-settings";
import { sendGmail } from "@/lib/gmail";
import { eventStatus } from "@/lib/google-calendar";

/** Public address of the CRM, for links and images in emails. */
export const appOrigin = () =>
  (process.env.URL || process.env.AUTH_URL?.replace(/\/api\/auth\/?$/, "") || "http://localhost:3000").replace(/\/$/, "");

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function safeZone(timeZone: string | null | undefined, fallback = brand.timeZone) {
  if (!timeZone) return fallback;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return timeZone;
  } catch {
    return fallback;
  }
}

export function formatDate(at: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: effectiveZone(safeZone(timeZone)), weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(at);
}
export function formatTime(at: Date, timeZone: string) {
  const zone = safeZone(timeZone);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: effectiveZone(zone), hour: "numeric", minute: "2-digit" }).format(at);
  // "GMT-6" isn't friendly; name Alberta's zone ourselves.
  const name = zone === "America/Edmonton" ? "Mountain Time" : new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value;
  return name ? `${time} ${name}` : time;
}
export const formatWhen = (at: Date, timeZone: string) => `${formatDate(at, timeZone)} at ${formatTime(at, timeZone)}`;

/** What the meeting emails need to know, stored on the meeting activity's metadata too. */
export type BookedMeeting = {
  title: string;
  start: Date;
  durationMin: number;
  guestFirstName: string;
  guestEmail: string;
  guestTimeZone: string;
  meetLink: string | null;
};

/** The guest's email card, in the same layout as the old HubSpot confirmation. */
function card(host: User, m: BookedMeeting, heading: string, intro: string) {
  const photo = bookingPhotoUrl(withDefaults(host.booking), appOrigin());
  const avatar = photo
    ? `<img src="${esc(photo)}" width="96" height="96" alt="" style="border-radius:48px;display:block;margin:0 auto;border:3px solid #F78FC9">`
    : `<div style="width:96px;height:96px;border-radius:48px;background:#e5e7eb;margin:0 auto;font-size:44px;line-height:96px;text-align:center;color:#374151">${esc(host.name.charAt(0).toUpperCase())}</div>`;
  const row = (label: string, value: string) =>
    `<p style="margin:16px 0 4px;color:#374151">${label}</p><p style="margin:0;font-size:15px">${value}</p>`;
  const location = m.meetLink ? `Google Meet: <a href="${esc(m.meetLink)}" style="color:${brand.colors.primary}">${esc(m.meetLink)}</a>` : "Google Meet (link in your calendar invite)";
  return `<div style="font-family:${brand.font},Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937;max-width:520px">
<p>Hi ${esc(m.guestFirstName)},</p>
<p>${intro}</p>
<div style="border:1px solid ${brand.colors.light};border-top:6px solid ${brand.colors.primary};border-radius:12px;padding:24px;margin:16px 0">
<h2 style="text-align:center;font-weight:700;font-size:22px;margin:0 0 20px;color:${brand.colors.dark}">${esc(heading)}</h2>
${avatar}
<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0 8px">
${row("Meeting", esc(m.title))}
${row("Email address", esc(m.guestEmail))}
${row("Date / time", `${esc(formatDate(m.start, m.guestTimeZone))}, ${esc(formatTime(m.start, m.guestTimeZone))} (${m.durationMin} minutes)`)}
${row("Location", location)}
</div>
<p>You'll also get a Google Calendar invite with the same link. If you need to change the time, just reply to this email.</p>
${host.emailSignature ?? `<p>${esc(host.name)}</p>`}
</div>`;
}

function text(host: User, m: BookedMeeting, intro: string) {
  return `Hi ${m.guestFirstName},\n\n${intro}\n\nMeeting: ${m.title}\nEmail address: ${m.guestEmail}\nDate / time: ${formatWhen(m.start, m.guestTimeZone)} (${m.durationMin} minutes)\nLocation: ${m.meetLink ? `Google Meet ${m.meetLink}` : "Google Meet (link in your calendar invite)"}\n\nIf you need to change the time, just reply to this email.\n\n${host.name}`;
}

export async function sendConfirmation(host: User, m: BookedMeeting) {
  await sendGmail(host, {
    from: host.gmailAddress ?? host.email,
    fromName: host.name,
    to: [m.guestEmail],
    subject: `You booked a meeting with ${host.name}`,
    html: card(host, m, `New Meeting Booked with ${host.name}`, "Thanks for booking a time with me. Here are the details:"),
    text: text(host, m, "Thanks for booking a time with me. Here are the details:"),
  });
}

function untilText(minutes: number) {
  if (minutes % 1440 === 0) return minutes === 1440 ? "tomorrow" : `in ${minutes / 1440} days`;
  if (minutes % 60 === 0) return minutes === 60 ? "in 1 hour" : `in ${minutes / 60} hours`;
  return `in ${minutes} minutes`;
}

export async function sendReminder(host: User, m: BookedMeeting, minutesBefore: number) {
  const intro = `A quick reminder that our meeting is ${untilText(minutesBefore)}. Here are the details:`;
  await sendGmail(host, {
    from: host.gmailAddress ?? host.email,
    fromName: host.name,
    to: [m.guestEmail],
    subject: `Reminder: ${m.title} ${untilText(minutesBefore)} with ${host.name}`,
    html: card(host, m, `Upcoming meeting with ${host.name}`, intro),
    text: text(host, m, intro),
  });
}

/**
 * Pre-meeting reminder emails for booked meetings (called by the 5-minute cron).
 * Each reminder (e.g. 1 day and 1 hour before) is sent once; if several are due at once
 * (a meeting booked 30 minutes out), only the closest one goes out.
 */
export async function sendDueBookingReminders() {
  const now = new Date();
  const hosts = await db.select().from(schema.users).where(isNotNull(schema.users.booking));
  let sent = 0;
  const errors: string[] = [];
  for (const host of hosts) {
    // Each meeting uses the reminders of the link it was booked on (the first link for older bookings).
    const links = bookingLinksOf(host);
    const linkFor = (slug: unknown) => links.find((l) => l.slug === slug) ?? links[0]!;
    const allReminders = links.flatMap((l) => l.reminders).filter((r) => r > 0);
    if (!allReminders.length || !host.gmailRefreshToken) continue;
    const maxAhead = Math.max(...allReminders) * 60_000;
    const upcoming = await db
      .select()
      .from(schema.activities)
      .where(
        and(
          eq(schema.activities.type, "meeting"),
          eq(schema.activities.ownerId, host.id),
          sql`(${schema.activities.metadata}->>'booked')::boolean`,
          sql`coalesce((${schema.activities.metadata}->>'cancelled')::boolean, false) = false`,
          gt(schema.activities.occurredAt, now),
          lte(schema.activities.occurredAt, new Date(now.getTime() + maxAhead)),
        ),
      );
    for (const a of upcoming) {
      const md = (a.metadata ?? {}) as Record<string, unknown>;
      const s = linkFor(md.bookingSlug);
      const reminders = s.reminders.filter((r) => r > 0);
      const done = Array.isArray(md.remindersSent) ? (md.remindersSent as number[]) : [];
      const minsLeft = (a.occurredAt.getTime() - now.getTime()) / 60_000;
      // Due = its time has come and it wasn't sent. Reminders set further out than the booking itself are skipped.
      const bookedAt = typeof md.bookedAt === "string" ? Date.parse(md.bookedAt) : a.createdAt.getTime();
      const leadMins = (a.occurredAt.getTime() - bookedAt) / 60_000;
      const due = reminders.filter((r) => !done.includes(r) && r >= minsLeft && r < leadMins);
      if (!due.length || typeof md.guestEmail !== "string") continue;
      // Cancelled in the CRM (meeting outcome set to Canceled): no reminders.
      if (typeof md.outcome === "string" && /^cancell?ed$/i.test(md.outcome)) continue;
      // Deleted or cancelled on Google Calendar: mark it cancelled here and send nothing.
      if (typeof md.calendarEventId === "string" && (await eventStatus(host, "primary", md.calendarEventId)) === "gone") {
        await db
          .update(schema.activities)
          .set({
            metadata: { ...md, cancelled: true, outcome: "Canceled", cancelledAt: now.toISOString(), cancelledVia: "google-calendar" },
            body: `${a.body ?? ""}\n\nCancelled: the event was deleted from Google Calendar, so no reminders were sent.`.trim(),
            updatedAt: new Date(),
          })
          .where(eq(schema.activities.id, a.id));
        continue;
      }
      const closest = Math.min(...due);
      try {
        await sendReminder(host, {
          title: a.subject ?? s.title,
          start: a.occurredAt,
          durationMin: typeof md.durationMin === "number" ? md.durationMin : s.durationMin,
          guestFirstName: typeof md.guestFirstName === "string" ? md.guestFirstName : "there",
          guestEmail: md.guestEmail,
          guestTimeZone: safeZone(typeof md.guestTimeZone === "string" ? md.guestTimeZone : null, s.timeZone),
          meetLink: typeof md.meetLink === "string" ? md.meetLink : null,
        }, closest);
        sent++;
      } catch (e) {
        errors.push(`${a.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
      // Mark every due one as handled so a missed earlier reminder isn't sent late.
      await db
        .update(schema.activities)
        .set({ metadata: { ...md, remindersSent: [...done, ...due] }, updatedAt: new Date() })
        .where(eq(schema.activities.id, a.id));
    }
  }
  return { sent, errors };
}

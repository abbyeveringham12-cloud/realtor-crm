"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { bookingHost, openSlots } from "@/lib/booking";
import { bookingLinksOf, effectiveZone } from "@/lib/booking-settings";
import { appBaseUrl, sendScheduledRow } from "@/lib/email-send";
import { currentUser } from "@/lib/session";

/** Server actions behind the email composer's toolbar (schedule send, meeting times, confidential). */

async function requireUser() {
  const user = await currentUser();
  if (!user) throw new Error("Not signed in");
  return user;
}

function revalidateRecord(contactId: string | null, dealId: string | null) {
  if (contactId) revalidatePath(`/contacts/${contactId}`);
  if (dealId) revalidatePath(`/deals/${dealId}`);
}

type Result = { ok: true } | { ok: false; error: string };

/** Scheduled emails: cancel one that hasn't gone out yet. */
export async function cancelScheduledEmail(id: string): Promise<Result> {
  await requireUser();
  const [row] = await db
    .update(schema.scheduledEmails)
    .set({ status: "canceled", updatedAt: new Date() })
    .where(and(eq(schema.scheduledEmails.id, id), eq(schema.scheduledEmails.status, "scheduled")))
    .returning();
  if (!row) return { ok: false, error: "It has already been sent or canceled." };
  revalidateRecord(row.contactId, row.dealId);
  return { ok: true };
}

/** Scheduled emails: send it right now instead of waiting (also retries a failed one). */
export async function sendScheduledEmailNow(id: string): Promise<Result> {
  await requireUser();
  const [row] = await db
    .update(schema.scheduledEmails)
    .set({ status: "sending", updatedAt: new Date() })
    .where(and(eq(schema.scheduledEmails.id, id), inArray(schema.scheduledEmails.status, ["scheduled", "failed"])))
    .returning();
  if (!row) return { ok: false, error: "It has already been sent or canceled." };
  const r = await sendScheduledRow(id);
  revalidateRecord(row.contactId, row.dealId);
  return r;
}

/** Confidential mode: stop the recipient from opening the message any more ("Remove access"). */
export async function removeConfidentialAccess(confidentialId: string): Promise<Result> {
  await requireUser();
  const [row] = await db
    .update(schema.confidentialEmails)
    .set({ revokedAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.confidentialEmails.id, confidentialId))
    .returning({ activityId: schema.confidentialEmails.activityId });
  if (!row) return { ok: false, error: "Not found" };
  if (row.activityId) {
    const [a] = await db.select().from(schema.activities).where(eq(schema.activities.id, row.activityId));
    if (a) {
      const meta = (a.metadata ?? {}) as Record<string, unknown>;
      const conf = (meta.confidential ?? {}) as Record<string, unknown>;
      await db
        .update(schema.activities)
        .set({ metadata: { ...meta, confidential: { ...conf, revokedAt: new Date().toISOString() } } })
        .where(eq(schema.activities.id, a.id));
      revalidateRecord(a.contactId, a.dealId);
    }
  }
  return { ok: true };
}

/* ---------------- Meeting times (calendar button) ---------------- */

export type MeetingLink = { slug: string; title: string; url: string; durationMin: number; timeZone: string };

/** The signed-in user's booking links, for "Insert booking link" / "Offer times you're free". */
export async function myMeetingLinks(): Promise<MeetingLink[]> {
  const user = await requireUser();
  const base = (await appBaseUrl()) ?? "";
  return (user.booking ? bookingLinksOf(user) : [])
    .filter((l) => l.enabled)
    .map((l) => ({ slug: l.slug, title: l.title, url: `${base}/book/${l.slug}`, durationMin: l.durationMin, timeZone: effectiveZone(l.timeZone) }));
}

/** Open times on one of the user's booking links (checked against their Google Calendar). */
export async function meetingOpenTimes(slug: string): Promise<{ ok: true; slots: string[]; timeZone: string } | { ok: false; error: string }> {
  const user = await requireUser();
  const host = await bookingHost(slug);
  if (!host || host.user.id !== user.id) return { ok: false, error: "Booking link not found." };
  if (!host.ready) return { ok: false, error: "Reconnect Google in Settings so the CRM can see your calendar." };
  try {
    const slots = await openSlots(host);
    return { ok: true, slots: slots.slice(0, 400).map((t) => new Date(t).toISOString()), timeZone: effectiveZone(host.settings.timeZone) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load your calendar" };
  }
}

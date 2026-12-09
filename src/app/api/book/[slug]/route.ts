import { automationStages, brand, leadSources } from "@brand";
import { and, desc, eq, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { bookingHost, isSlotOpen, openSlots } from "@/lib/booking";
import { isEmailBlocked } from "@/lib/booking-settings";
import { createMeetEvent } from "@/lib/google-calendar";
import { esc, formatWhen, safeZone, sendConfirmation } from "@/lib/booking-emails";
import { sendGmail } from "@/lib/gmail";
import { upsertLead } from "@/lib/leads";

/**
 * Public booking page API (no sign-in).
 * GET  -> open start times (ISO) for the next few weeks, checked against the host's Google Calendar.
 * POST -> book one: creates the Calendar event with Google Meet, adds/updates the contact, opens or
 *         advances a deal to the "meeting booked" stage (brand.config.ts), logs the meeting, and emails the guest and the host.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const host = await bookingHost((await params).slug);
  if (!host) return NextResponse.json({ error: "This booking page isn't available." }, { status: 404 });
  if (host.settings.paused) return NextResponse.json({ error: PAUSED }, { status: 503 });
  if (!host.ready) return NextResponse.json({ error: "Booking isn't open yet. Please check back soon." }, { status: 503 });
  try {
    const slots = await openSlots(host);
    return NextResponse.json({ slots: slots.map((t) => new Date(t).toISOString()) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("booking slots", e);
    return NextResponse.json({ error: "Couldn't load open times. Please try again in a minute." }, { status: 502 });
  }
}

const PAUSED = "Bookings are paused right now. Please check back soon.";

const bookingBody = z.object({
  start: z.iso.datetime(),
  timeZone: z.string().max(64).optional(),
  firstName: z.string().trim().min(1, "First name is required").max(100),
  lastName: z.string().trim().min(1, "Last name is required").max(100),
  email: z.email("Enter a valid email address").max(200),
  phone: z.string().trim().min(7, "Enter a valid phone number").max(40),
  address: z.string().trim().max(200).optional(),
  city: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(4000).optional(),
  /** Honeypot: real people never see or fill this. */
  website: z.string().optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const host = await bookingHost((await params).slug);
  if (!host || !host.ready) return NextResponse.json({ error: "This booking page isn't available." }, { status: 404 });
  if (host.settings.paused) return NextResponse.json({ error: PAUSED }, { status: 503 });

  const parsed = bookingBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Please check the form." }, { status: 400 });
  const b = parsed.data;
  if (b.website) return NextResponse.json({ ok: true }); // bot
  if (isEmailBlocked(b.email, host.settings.blockedEmails)) {
    return NextResponse.json({ error: "Sorry, this email can't be used to book a meeting." }, { status: 403 });
  }
  // Address and city are optional.
  const address = b.address || null;
  const city = b.city || null;
  const location = [address, city].filter(Boolean).join(", ") || null;

  const s = host.settings;
  const start = new Date(b.start);
  const end = new Date(start.getTime() + s.durationMin * 60_000);
  try {
    if (!(await isSlotOpen(host, start.getTime()))) {
      return NextResponse.json({ error: "Sorry, that time was just taken. Please pick another time.", taken: true }, { status: 409 });
    }
  } catch (e) {
    console.error("booking check", e);
    return NextResponse.json({ error: "Couldn't check the calendar. Please try again in a minute." }, { status: 502 });
  }

  const guestName = `${b.firstName} ${b.lastName}`;
  const answers: [string, string][] = [
    ["Name", guestName],
    ["Email", b.email],
    ["Mobile phone", b.phone],
    ...(location ? [["Address", location] as [string, string]] : []),
    ["Anything that will help prepare for the meeting", b.notes || "—"],
  ];
  const answersText = answers.map(([q, a]) => `${q}\n${a}`).join("\n\n");
  const crmBase = new URL(req.url).origin;

  // 1. Calendar event (Google sends the guest the invite). If this fails nothing else happens.
  let event: Awaited<ReturnType<typeof createMeetEvent>>;
  try {
    event = await createMeetEvent(host.user, "primary", {
      summary: `${s.title} (${guestName})`,
      description: `${answersText}\n\nBooked through the ${brand.name} booking page.`,
      start,
      end,
      timeZone: s.timeZone,
      attendees: [{ email: b.email, displayName: guestName }],
      requestId: randomUUID(),
    });
  } catch (e) {
    console.error("booking event", e);
    return NextResponse.json({ error: "Couldn't add the meeting to the calendar. Please try again in a minute." }, { status: 502 });
  }

  // 2. CRM: contact, deal, meeting on the timeline.
  const message = [location && `Address: ${location}`, b.notes && `Notes: ${b.notes}`].filter(Boolean).join("\n");
  const { contactId, dealId } = await db.transaction(async (tx) => {
    const lead = await upsertLead(tx, {
      firstName: b.firstName,
      lastName: b.lastName,
      email: b.email,
      phone: b.phone,
      source: "Booking page",
      leadSource: leadSources[0] ?? null,
      message,
    });
    await tx
      .update(schema.contacts)
      .set({ ownerId: host.user.id })
      .where(and(eq(schema.contacts.id, lead.contactId), isNull(schema.contacts.ownerId)));
    // Fill in the address and city, unless an address is already on the contact.
    if (address || city) {
      await tx
        .update(schema.contacts)
        .set({ address, city, updatedAt: new Date() })
        .where(and(eq(schema.contacts.id, lead.contactId), isNull(schema.contacts.address)));
    }

    const stages = await tx.select().from(schema.stages);
    const byPos = [...stages].sort((a, c) => a.position - c.position);
    const target = stages.find((st) => !!automationStages.meetingBooked && st.label.trim().toLowerCase() === automationStages.meetingBooked.toLowerCase()) ?? byPos.find((st) => st.kind === "open") ?? byPos[0];

    const open = await tx
      .select({ deal: schema.deals, stage: schema.stages })
      .from(schema.deals)
      .innerJoin(schema.stages, eq(schema.deals.stageId, schema.stages.id))
      .where(and(eq(schema.deals.contactId, lead.contactId), eq(schema.stages.kind, "open")))
      .orderBy(desc(schema.deals.updatedAt))
      .limit(1);

    const now = new Date();
    let dealId: string | null = null;
    if (open[0]) {
      const { deal, stage } = open[0];
      dealId = deal.id;
      const patch: Partial<typeof schema.deals.$inferInsert> = { updatedAt: now };
      if (!deal.address && location) patch.address = location;
      // Move it forward to Appointment Scheduled, never backward.
      if (target && stage.position < target.position) {
        await tx.update(schema.stageHistory).set({ exitedAt: now }).where(and(eq(schema.stageHistory.dealId, deal.id), isNull(schema.stageHistory.exitedAt)));
        await tx.insert(schema.stageHistory).values({ dealId: deal.id, stageId: target.id, enteredAt: now });
        Object.assign(patch, { stageId: target.id, stageEnteredAt: now, sortOrder: -now.getTime() / 1000 });
      }
      await tx.update(schema.deals).set(patch).where(eq(schema.deals.id, deal.id));
    } else if (target) {
      const [d] = await tx
        .insert(schema.deals)
        .values({
          name: lead.name,
          contactId: lead.contactId,
          stageId: target.id,
          ownerId: host.user.id,
          dealType: "inbound",
          address: location,
          description: b.notes || null,
          stageEnteredAt: now,
          sortOrder: -now.getTime() / 1000,
        })
        .returning();
      await tx.insert(schema.stageHistory).values({ dealId: d!.id, stageId: target.id, enteredAt: now });
      dealId = d!.id;
    }

    await tx.insert(schema.activities).values({
      type: "meeting",
      contactId: lead.contactId,
      dealId,
      ownerId: host.user.id,
      subject: s.title,
      body: `Booked on the booking page for ${formatWhen(start, s.timeZone)}.\n\n${answersText}${event.meetLink ? `\n\nGoogle Meet: ${event.meetLink}` : ""}`,
      occurredAt: start,
      metadata: {
        outcome: "Scheduled",
        booked: true,
        endAt: end.toISOString(),
        meetLink: event.meetLink,
        calendarEventId: event.id,
        calendarLink: event.htmlLink,
        guestTimeZone: safeZone(b.timeZone, s.timeZone),
        guestEmail: b.email.toLowerCase(),
        guestFirstName: b.firstName,
        durationMin: s.durationMin,
        bookingSlug: s.slug,
        bookedAt: new Date().toISOString(),
        remindersSent: [],
      },
      externalId: `gcal:${event.id}`,
    });
    return { contactId: lead.contactId, dealId };
  });

  // 3. Emails from the host's Gmail. Failures here don't undo the booking.
  const hostWhen = formatWhen(start, s.timeZone);
  const meetHtml = event.meetLink ? `<p><b>Google Meet:</b> <a href="${esc(event.meetLink)}">${esc(event.meetLink)}</a></p>` : "";
  const from = host.user.gmailAddress ?? host.user.email;
  try {
    await sendConfirmation(host.user, {
      title: s.title,
      start,
      durationMin: s.durationMin,
      guestFirstName: b.firstName,
      guestEmail: b.email,
      guestTimeZone: safeZone(b.timeZone, s.timeZone),
      meetLink: event.meetLink,
    });
  } catch (e) {
    console.error("booking guest email", e);
  }
  try {
    const rows = answers.map(([q, a]) => `<tr><td style="padding:4px 12px 4px 0;color:#64748b;vertical-align:top">${esc(q)}</td><td style="padding:4px 0">${esc(a).replace(/\n/g, "<br>")}</td></tr>`).join("");
    await sendGmail(host.user, {
      from,
      fromName: brand.appName,
      to: [host.user.email],
      subject: `New booking: ${guestName}, ${hostWhen}`,
      html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937">
<p><b>${esc(guestName)}</b> booked <b>${esc(s.title)}</b> for <b>${esc(hostWhen)}</b>.</p>
${meetHtml}
<table style="border-collapse:collapse;font-size:14px">${rows}</table>
<p><a href="${crmBase}/contacts/${contactId}">Open the contact in the CRM</a>${dealId ? ` · <a href="${crmBase}/deals/${dealId}">Open the deal</a>` : ""}${event.htmlLink ? ` · <a href="${esc(event.htmlLink)}">Open in Google Calendar</a>` : ""}</p>
</div>`,
      text: `${guestName} booked ${s.title} for ${hostWhen}.\n${event.meetLink ? `Google Meet: ${event.meetLink}\n` : ""}\n${answersText}\n\nContact: ${crmBase}/contacts/${contactId}`,
    });
  } catch (e) {
    console.error("booking host email", e);
  }

  return NextResponse.json({ ok: true, start: start.toISOString(), end: end.toISOString(), meetLink: event.meetLink });
}

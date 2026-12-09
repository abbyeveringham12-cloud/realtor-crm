import { brand } from "@brand";
import { and, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { cronSecret } from "@/lib/crypto";
import { dateTime, fullName } from "@/lib/format";
import { sendGmail } from "@/lib/gmail";
import { sendDueBookingReminders } from "@/lib/booking-emails";
import { syncAllGmail } from "@/lib/gmail-sync";
import { runAgreementAutomation } from "@/lib/agreements";

const { activities, users, contacts, deals } = schema;

/**
 * Expires agreements and sends their automatic signing reminders. Emails task reminders that are due (at the reminder time, and again at the due time when the reminder was earlier), and pre-meeting reminders for booked meetings, and logs new Gmail emails with contacts. Called every 5 minutes by netlify/functions/task-reminders.mts.
 * The reminder goes to the task's assignee, sent from their own Gmail if connected, else from any
 * teammate's connected Gmail.
 */
export async function POST(req: Request) {
  if (req.headers.get("x-cron-secret") !== cronSecret()) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const now = new Date();
  const select = { task: activities, owner: users, contact: contacts, dealName: deals.name };
  // 1. Reminders: at the reminder time chosen on the task.
  const due = await db
    .select(select)
    .from(activities)
    .leftJoin(users, eq(activities.ownerId, users.id))
    .leftJoin(contacts, eq(activities.contactId, contacts.id))
    .leftJoin(deals, eq(activities.dealId, deals.id))
    .where(
      and(
        eq(activities.type, "task"),
        isNull(activities.completedAt),
        isNotNull(activities.reminderAt),
        isNull(activities.reminderSentAt),
        lte(activities.reminderAt, now),
      ),
    )
    .limit(25);
  // 2. Due now: a task with a reminder set earlier than its due time also gets an email when it's due
  //    (within the last day, so an old backlog isn't sent all at once).
  const dueNow = await db
    .select(select)
    .from(activities)
    .leftJoin(users, eq(activities.ownerId, users.id))
    .leftJoin(contacts, eq(activities.contactId, contacts.id))
    .leftJoin(deals, eq(activities.dealId, deals.id))
    .where(
      and(
        eq(activities.type, "task"),
        isNull(activities.completedAt),
        isNotNull(activities.reminderAt),
        sql`${activities.reminderAt} < ${activities.dueAt}`,
        lte(activities.dueAt, now),
        sql`${activities.dueAt} > ${new Date(now.getTime() - 86400_000).toISOString()}`,
        sql`${activities.metadata}->>'dueEmailSentAt' is null`,
      ),
    )
    .limit(25);
  // Booked meetings: reminder emails to the guest (1 day / 1 hour before by default).
  const booking = await sendDueBookingReminders().catch((e) => {
    console.error("[booking reminders]", e);
    return { sent: 0, errors: [String(e)] };
  });
  if (booking.errors.length) console.warn("[booking reminders]", booking.errors.join("; "));
  // E-signature: expire agreements past their date, and automatic reminders to owners who haven't signed.
  const agreementJobs = await runAgreementAutomation(now).catch((e) => {
    console.error("[agreement automation]", e);
    return { expired: 0, reminded: 0 };
  });
  if (agreementJobs.expired || agreementJobs.reminded) console.log("[agreement automation]", agreementJobs);
  // Emails sent or received in Gmail itself: log the ones with a contact on them.
  const gmail = await syncAllGmail().catch((e) => ({ logged: 0, errors: [String(e)] }));
  if (gmail.errors.length) console.warn("[gmail sync]", gmail.errors.join("; "));
  if (!due.length && !dueNow.length) return NextResponse.json({ sent: 0, bookingReminders: booking.sent, gmailLogged: gmail.logged });

  const senders = await db.select().from(users).where(isNotNull(users.gmailRefreshToken));
  const base = (process.env.URL || process.env.AUTH_URL?.replace(/\/api\/auth\/?$/, "") || new URL(req.url).origin).replace(/\/$/, "");
  let sent = 0;
  const errors: string[] = [];
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  /** Email the task's assignee, from their own Gmail if connected, else from any teammate's. */
  const notify = async ({ task, owner, contact, dealName }: (typeof due)[number], kind: "reminder" | "due") => {
    const to = owner?.gmailAddress ?? owner?.email;
    const sender = senders.find((s) => s.id === owner?.id) ?? senders[0];
    if (!to || !sender) throw new Error("no recipient or no connected Gmail");
    const link = task.dealId ? `${base}/deals/${task.dealId}` : task.contactId ? `${base}/contacts/${task.contactId}` : `${base}/tasks`;
    const about = [contact ? fullName(contact) : null, dealName].filter(Boolean).join(" · ");
    const title = task.subject || "Task";
    const high = task.priority === "high";
    const prefix = kind === "due" ? "Due now" : "Reminder";
    await sendGmail(sender, {
      from: sender.gmailAddress ?? sender.email,
      fromName: brand.appName,
      to: [to],
      subject: `${prefix}: ${high ? "🔴 " : ""}${title}`,
      text: `${title}${high ? " (high priority)" : ""}\n${about ? `${about}\n` : ""}Due ${task.dueAt ? dateTime(task.dueAt) : "—"}\n\n${task.body ?? ""}\n\n${link}`,
      html: `<p><b>${esc(title)}</b>${high ? ' <span style="color:#dc2626">● High priority</span>' : ""}</p>${about ? `<p>${esc(about)}</p>` : ""}<p>Due ${task.dueAt ? esc(dateTime(task.dueAt)) : "—"}</p>${task.bodyHtml ?? ""}<p><a href="${link}">Open in CRM</a></p>`,
    });
  };
  for (const row of due) {
    try {
      await notify(row, "reminder");
      await db.update(activities).set({ reminderSentAt: new Date() }).where(eq(activities.id, row.task.id));
      sent++;
    } catch (e) {
      errors.push(`${row.task.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  for (const row of dueNow) {
    // When its reminder only just went out in this run, that email is enough.
    if (!due.some((d) => d.task.id === row.task.id)) {
      try {
        await notify(row, "due");
        sent++;
      } catch (e) {
        errors.push(`${row.task.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    await db
      .update(activities)
      .set({ metadata: { ...((row.task.metadata ?? {}) as Record<string, unknown>), dueEmailSentAt: new Date().toISOString() } })
      .where(eq(activities.id, row.task.id));
  }
  if (errors.length) console.warn("[reminders]", errors.join("; "));
  return NextResponse.json({ sent, errors: errors.length, bookingReminders: booking.sent, gmailLogged: gmail.logged });
}

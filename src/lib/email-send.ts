import { APP_TIME_ZONE } from "@/lib/format";
import { brand } from "@brand";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { desc, eq, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { db, schema } from "@/db";
import type { User } from "@/db/schema";
import { addEmailTracking } from "@/lib/email-tracking";
import { inlineDataImages, sendGmail } from "@/lib/gmail";
import { deleteDrafts } from "@/lib/gmail-inbox";
import { cleanEmailHtml, htmlToText } from "@/lib/html";
import { fillMergeFields, type MergeValues } from "@/lib/merge-fields";

/**
 * Sending email from the CRM: shared by the composer, template sends, and scheduled sends (which run
 * from the cron job, with no one signed in). Not a server action module: nothing here is callable from
 * the browser directly.
 */

const { activities, contacts, deals } = schema;

export const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
export const MAX_ATTACH_BYTES = 4 * 1024 * 1024;

export type Attachment = { filename: string; contentType: string; data: Buffer };
export type Confidential = { expiresAt: Date; passcodePhone: string | null };

/** The CRM's public address, for tracking links in emails (Netlify sets URL in production). */
export async function appBaseUrl() {
  // The address the request came in on first: Netlify's URL env var can name another address for the site,
  // which shows Netlify's 404 page for tracked links and pixels. Env is the fallback (no request, e.g. scripts).
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    if (host && !/^(localhost|127\.|0\.0\.0\.0)/.test(host)) return `${h.get("x-forwarded-proto") ?? "https"}://${host}`;
  } catch {
    // not in a request
  }
  const env = process.env.URL || process.env.AUTH_URL?.replace(/\/api\/auth\/?$/, "");
  return env ? env.replace(/\/$/, "") : null;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const fmtDate = (d: Date) =>
  d.toLocaleDateString("en-US", { timeZone: APP_TIME_ZONE, weekday: "short", month: "short", day: "numeric", year: "numeric" });

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** Send one email through the user's Gmail and log it on the contact/deal. Returns the new activity id. */
export async function deliverEmail(
  user: User,
  m: {
    to: string[];
    cc?: string[];
    bcc?: string[];
    subject: string;
    bodyHtml: string;
    includeSignature: boolean;
    track: boolean;
    attachments?: Attachment[];
    contactId: string | null;
    dealId: string | null;
    extraMetadata?: Record<string, unknown>;
    confidential?: Confidential | null;
    /** Reply in an existing Gmail thread (sequence follow-ups, Inbox replies). */
    thread?: { threadId: string; inReplyTo: string | null } | null;
    /** The email being replied to, quoted under the reply like Gmail does. Not saved on the timeline. */
    quoteHtml?: string | null;
  },
) {
  const signature = m.includeSignature ? cleanEmailHtml(user.emailSignature) : null;
  const quote = m.quoteHtml ? cleanEmailHtml(m.quoteHtml) : null;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px">${m.bodyHtml}${signature ? `<br><div>${signature}</div>` : ""}${quote ? `<br><div class="gmail_quote">${quote}</div>` : ""}</div>`;
  const text = [htmlToText(m.bodyHtml), signature ? htmlToText(signature) : "", quote ? htmlToText(quote).split("\n").map((l) => `> ${l}`).join("\n") : ""].filter(Boolean).join("\n\n");
  const loggedText = [htmlToText(m.bodyHtml), signature ? htmlToText(signature) : ""].filter(Boolean).join("\n\n");
  const attachments = m.attachments ?? [];
  const cc = m.cc ?? [];
  const bcc = m.bcc ?? [];
  const from = user.gmailAddress ?? user.email;
  const activityId = randomUUID();
  const base = await appBaseUrl();

  let outHtml = html;
  let outText = text;
  let confidentialMeta: Record<string, unknown> | null = null;
  if (m.confidential) {
    // Confidential mode: the email only carries a link; the message itself is shown on the CRM's page.
    if (!base) throw new Error("Confidential mode needs the CRM's address (URL) to be set.");
    if (attachments.length) throw new Error("Attachments can't be sent in confidential mode. Remove them or turn confidential mode off.");
    const token = randomBytes(24).toString("base64url");
    const [row] = await db
      .insert(schema.confidentialEmails)
      .values({
        tokenHash: hashToken(token),
        ownerId: user.id,
        activityId,
        senderName: user.name,
        subject: m.subject,
        html: cleanEmailHtml(html) ?? "",
        expiresAt: m.confidential.expiresAt,
        passcodePhone: m.confidential.passcodePhone,
      })
      .returning({ id: schema.confidentialEmails.id });
    const link = `${base}/c/${token}`;
    const expires = fmtDate(m.confidential.expiresAt);
    outHtml = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937;max-width:520px">
<div style="border:1px solid #d5eef6;border-radius:12px;padding:24px">
<p style="margin:0 0 4px;font-size:16px"><b>${esc(user.name)}</b> has sent you a confidential email</p>
<p style="margin:0 0 16px;color:#475569">${esc(m.subject)}</p>
<p style="margin:0 0 20px"><a href="${link}" style="display:inline-block;background:${brand.colors.primary};color:#ffffff;text-decoration:none;font-weight:600;padding:10px 22px;border-radius:999px">View the email</a></p>
<p style="margin:0;font-size:12px;color:#64748b">This message expires on ${esc(expires)}.${m.confidential.passcodePhone ? " You'll get a passcode by text to open it." : ""} It can't be forwarded, copied, printed or downloaded.</p>
</div></div>`;
    outText = `${user.name} has sent you a confidential email: ${m.subject}\n\nView the email: ${link}\n\nThis message expires on ${expires}.`;
    confidentialMeta = { confidential: { id: row!.id, expiresAt: m.confidential.expiresAt.toISOString(), passcode: !!m.confidential.passcodePhone } };
  }

  const tracked = m.track && !!base;
  const trackedHtml = tracked ? addEmailTracking(outHtml, activityId, base!) : outHtml;
  const { html: sentHtml, inline } = inlineDataImages(trackedHtml);
  const sent = await sendGmail(user, { from, fromName: user.name, to: m.to, cc, bcc, subject: m.subject, html: sentHtml, text: outText, attachments, inline, threadId: m.thread?.threadId, inReplyTo: m.thread?.inReplyTo });

  await db.insert(activities).values({
    id: activityId,
    type: "email",
    direction: "OUTBOUND",
    subject: m.subject,
    body: loggedText,
    bodyHtml: cleanEmailHtml(`${m.bodyHtml}${signature ? `<br>${signature}` : ""}`),
    contactId: m.contactId,
    dealId: m.dealId,
    ownerId: user.id,
    occurredAt: new Date(),
    externalId: `gmail:${sent.id}`,
    metadata: {
      source: "gmail",
      from,
      to: m.to,
      cc,
      bcc,
      threadId: sent.threadId,
      tracked,
      attachments: attachments.map((a) => ({ name: a.filename, size: a.data.length })),
      ...confidentialMeta,
      ...m.extraMetadata,
    },
  });
  return activityId;
}

export type TemplateEmailInput = {
  contactId: string;
  subject?: string;
  body: string;
  includeSignature?: boolean;
  track?: boolean;
  templateId?: string | null;
  cc?: string[];
  dealId?: string | null;
};

/** The contact and the deal a template send is logged on (the given deal if it's theirs, else their latest). */
export async function templateTarget(contactId: string, dealId?: string | null) {
  const [c] = await db.select().from(contacts).where(eq(contacts.id, contactId));
  if (!c) return null;
  const [deal] = await db
    .select({ id: deals.id, name: deals.name })
    .from(deals)
    .where(eq(deals.contactId, c.id))
    .orderBy(dealId && z.uuid().safeParse(dealId).success ? sql`${deals.id} = ${dealId} desc` : sql`1`, desc(deals.updatedAt))
    .limit(1);
  const merge = (user: Pick<User, "name">): MergeValues => ({
    first_name: c.firstName,
    last_name: c.lastName,
    full_name: [c.firstName, c.lastName].filter(Boolean).join(" "),
    email: c.email,
    phone: c.phone,
    city: c.city,
    deal_name: deal?.name,
    my_first_name: user.name.split(/\s+/)[0],
    my_name: user.name,
  });
  return { contact: c, deal: deal ?? null, merge };
}

/** Email a template to one contact with their merge fields filled in, from `user`'s Gmail. */
export async function sendTemplateEmailAs(user: User, input: TemplateEmailInput) {
  if (!user.gmailRefreshToken) throw new Error("Connect Gmail in Settings before sending.");
  const t = await templateTarget(input.contactId, input.dealId);
  if (!t) throw new Error("Contact not found");
  const to = t.contact.email?.trim().toLowerCase();
  if (!to || !EMAIL_RE.test(to)) throw new Error("No email address");
  const merge = t.merge(user);
  const subject = fillMergeFields(input.subject ?? "", merge).trim();
  if (!subject) throw new Error("Add a subject.");
  const bodyHtml = cleanEmailHtml(fillMergeFields(input.body, merge, { html: true })) ?? "";
  const cc = [...new Set((input.cc ?? []).map((e) => e.trim().toLowerCase()))].filter((e) => EMAIL_RE.test(e) && e !== to).slice(0, 10);
  await deliverEmail(user, {
    to: [to],
    cc,
    subject,
    bodyHtml,
    includeSignature: input.includeSignature ?? true,
    track: input.track ?? true,
    contactId: t.contact.id,
    dealId: t.deal?.id ?? null,
    extraMetadata: { sentFrom: "template", templateId: input.templateId ?? null },
  });
  return { contactId: t.contact.id, dealId: t.deal?.id ?? null };
}

/** Everything needed to send a composed email, stored as-is for scheduled sends. */
export type ComposePayload = {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  bodyHtml: string;
  includeSignature: boolean;
  track: boolean;
  attachments: { filename: string; contentType: string; b64: string }[];
  contactId: string | null;
  dealId: string | null;
  followUp: { type: string; dueAt: string | null } | null;
  completeTaskId: string | null;
  confidential: { expiresAt: string; passcodePhone: string | null } | null;
  /** Inbox replies: continue this Gmail thread. */
  thread?: { threadId: string; inReplyTo: string | null } | null;
  /** Inbox replies: the earlier email, quoted under the reply in the sent email (not on the timeline). */
  quoteHtml?: string | null;
  /** Sent from an Inbox draft: discard that Gmail draft once it's gone out. */
  draftId?: string | null;
};

/** Send a composed email now, then add the follow-up task and complete the task it came from. */
export async function runCompose(user: User, p: ComposePayload) {
  await deliverEmail(user, {
    to: p.to,
    cc: p.cc,
    bcc: p.bcc,
    subject: p.subject,
    bodyHtml: p.bodyHtml,
    includeSignature: p.includeSignature,
    track: p.track,
    attachments: p.attachments.map((a) => ({ filename: a.filename, contentType: a.contentType, data: Buffer.from(a.b64, "base64") })),
    contactId: p.contactId,
    dealId: p.dealId,
    confidential: p.confidential ? { expiresAt: new Date(p.confidential.expiresAt), passcodePhone: p.confidential.passcodePhone } : null,
    thread: p.thread ?? null,
    quoteHtml: p.quoteHtml ?? null,
  });
  if (p.draftId) await deleteDrafts(user, [p.draftId]).catch(() => null);
  if (p.followUp) {
    const type = p.followUp.type;
    await db.insert(activities).values({
      type: "task",
      subject: `Follow up: ${p.subject}`,
      taskType: ["todo", "call", "email"].includes(type) ? type : "todo",
      dueAt: p.followUp.dueAt ? new Date(p.followUp.dueAt) : null,
      contactId: p.contactId,
      dealId: p.dealId,
      ownerId: user.id,
      occurredAt: new Date(),
      metadata: { source: "email-follow-up" },
    });
  }
  // Sent from a task's "Write email" button: that task is done.
  if (p.completeTaskId && z.uuid().safeParse(p.completeTaskId).success) {
    await db
      .update(activities)
      .set({ completedAt: new Date(), updatedAt: new Date() })
      .where(sql`${activities.id} = ${p.completeTaskId} and ${activities.type} = 'task' and ${activities.completedAt} is null`);
  }
}

/**
 * Send the scheduled emails that are due. Each row is claimed first (status -> sending), so two runs
 * never send the same email twice. Called every minute by the scheduled-emails cron.
 */
export async function sendDueScheduledEmails(limit = 20) {
  const claimed = await db.execute<{ id: string }>(sql`
    update scheduled_emails set status = 'sending', updated_at = now()
    where id in (
      select id from scheduled_emails where status = 'scheduled' and send_at <= now()
      order by send_at limit ${limit} for update skip locked
    )
    returning id`);
  const ids = (Array.isArray(claimed) ? claimed : (claimed as { rows?: { id: string }[] }).rows ?? []).map((r) => r.id);
  let sent = 0;
  const errors: string[] = [];
  for (const id of ids) {
    const r = await sendScheduledRow(id);
    if (r.ok) sent++;
    else errors.push(`${id}: ${r.error}`);
  }
  return { sent, errors, contactIds: [] as string[] };
}

/** Send one scheduled email (already claimed or picked by "Send now"); records sent or failed. */
export async function sendScheduledRow(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const [row] = await db.select().from(schema.scheduledEmails).where(eq(schema.scheduledEmails.id, id));
  if (!row) return { ok: false, error: "not found" };
  try {
    const [owner] = await db.select().from(schema.users).where(eq(schema.users.id, row.ownerId));
    if (!owner?.gmailRefreshToken) throw new Error("Gmail isn't connected for the sender. Reconnect Google in Settings.");
    if (row.kind === "template") await sendTemplateEmailAs(owner, row.payload as unknown as TemplateEmailInput);
    else await runCompose(owner, row.payload as unknown as ComposePayload);
    await db
      .update(schema.scheduledEmails)
      // Attachments aren't needed once it's gone out.
      .set({ status: "sent", sentAt: new Date(), error: null, payload: { ...row.payload, attachments: [] }, updatedAt: new Date() })
      .where(eq(schema.scheduledEmails.id, id));
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await db.update(schema.scheduledEmails).set({ status: "failed", error, updatedAt: new Date() }).where(eq(schema.scheduledEmails.id, id));
    return { ok: false, error };
  }
}

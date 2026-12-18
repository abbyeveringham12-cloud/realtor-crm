import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Automation, User } from "@/db/schema";
import { deliverEmail, EMAIL_RE } from "@/lib/email-send";
import { APP_TIME_ZONE } from "@/lib/format";
import { cleanEmailHtml, cleanHtml, htmlToText } from "@/lib/html";
import { fillMergeFields } from "@/lib/merge-fields";
import { normalizePhone } from "@/lib/phone";
import { upsertQuoMessage } from "@/lib/quo";
import { listQuoInboxes, sendQuoText } from "@/lib/quo-api";
import { pickDefaultInbox } from "@/lib/quo-defaults";
import { localParts, zonedTime } from "@/lib/sequence-schedule";
import { sequenceMerge } from "@/lib/sequences";
import { syncTaskCalendar } from "@/lib/task-calendar";

/**
 * Templates > Automations engine. When a deal enters a stage, every active automation that matches
 * (that stage or any stage; all deals or that deal) runs once for that deal and stage: it adds a task,
 * or sends an email or text to the deal's contact from the deal owner. Called right after a move in the
 * CRM, and from the automations cron every 5 minutes for moves made elsewhere (bookings, agreements,
 * the website popup, AI assistants). Not a server action module.
 */

const { automations, automationRuns, activities, contacts, deals, users, templates, stageHistory } = schema;

export const ACTION_LABEL: Record<string, string> = { task: "Create a task", email: "Send an email", sms: "Send a text" };

/** Run the automations for a deal that just entered `stageId`. `actorId` = who moved it (used if the deal has no owner). */
export async function runAutomationsForDeal(dealId: string, stageId: string, actorId: string | null = null) {
  const rules = await db
    .select()
    .from(automations)
    .where(
      and(
        eq(automations.active, true),
        sql`(${automations.stageId} is null or ${automations.stageId} = ${stageId})`,
        sql`(${automations.dealId} is null or ${automations.dealId} = ${dealId})`,
      ),
    );
  const results: string[] = [];
  for (const rule of rules) results.push(await runOne(rule, dealId, stageId, actorId));
  return results;
}

/** Cron: stage moves in the last 2 days that an automation hasn't handled yet. */
export async function runPendingAutomations(limit = 25) {
  const rows = await db.execute<{ automation_id: string; deal_id: string; stage_id: string }>(sql`
    select a.id as automation_id, sh.deal_id, sh.stage_id
    from ${stageHistory} sh
    join ${automations} a on a.active
      and (a.stage_id is null or a.stage_id = sh.stage_id)
      and (a.deal_id is null or a.deal_id = sh.deal_id)
      and sh.entered_at >= a.armed_at
    where sh.entered_at > now() - interval '2 days'
      and not exists (select 1 from ${automationRuns} r where r.automation_id = a.id and r.deal_id = sh.deal_id and r.stage_id = sh.stage_id)
    order by sh.entered_at
    limit ${limit}`);
  const list = Array.isArray(rows) ? rows : ((rows as { rows?: unknown[] }).rows ?? []);
  let ran = 0;
  const errors: string[] = [];
  for (const r of list as { automation_id: string; deal_id: string; stage_id: string }[]) {
    const [rule] = await db.select().from(automations).where(eq(automations.id, r.automation_id));
    if (!rule) continue;
    const out = await runOne(rule, r.deal_id, r.stage_id, null);
    ran++;
    if (out.startsWith("failed")) errors.push(out);
  }
  return { ran, errors };
}

/** Claim the (automation, deal, stage) run so it happens only once, then do it. */
async function runOne(rule: Automation, dealId: string, stageId: string, actorId: string | null): Promise<string> {
  const [claim] = await db
    .insert(automationRuns)
    .values({ automationId: rule.id, dealId, stageId, status: "running" })
    .onConflictDoNothing()
    .returning({ id: automationRuns.id });
  if (!claim) return "already ran";
  const finish = (status: string, detail: string | null, activityId: string | null = null) =>
    db.update(automationRuns).set({ status, detail, activityId, at: new Date() }).where(eq(automationRuns.id, claim.id));
  try {
    const r = await perform(rule, dealId, actorId);
    await finish(r.status, r.detail, r.activityId);
    return r.status;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finish("failed", message);
    return `failed: ${message}`;
  }
}

type Outcome = { status: "done" | "skipped"; detail: string | null; activityId: string | null };

async function perform(rule: Automation, dealId: string, actorId: string | null): Promise<Outcome> {
  const [deal] = await db.select().from(deals).where(eq(deals.id, dealId));
  if (!deal) return { status: "skipped", detail: "Deal not found", activityId: null };
  const senderId = deal.ownerId ?? actorId;
  const [sender] = senderId ? await db.select().from(users).where(eq(users.id, senderId)) : [];
  const merge = deal.contactId ? await sequenceMerge(deal.contactId, deal.id, sender ?? null) : null;
  const fill = (v: string, html = false) => (merge ? fillMergeFields(v, merge, { html }) : v.replaceAll("{deal_name}", deal.name));
  const meta = { source: "automation", automationId: rule.id, automationName: rule.name };

  if (rule.action === "task") {
    const now = new Date();
    const today = localParts(now, APP_TIME_ZONE);
    const [hh, mm] = (rule.dueTime || "09:00").split(":").map(Number);
    const day = new Date(Date.UTC(today.y, today.m - 1, today.d + Math.max(0, rule.dueDays)));
    const dueAt = zonedTime({ y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate() }, (hh || 0) * 60 + (mm || 0), APP_TIME_ZONE);
    const notesHtml = rule.body ? cleanHtml(fill(textToHtml(rule.body), true)) : null;
    const [a] = await db
      .insert(activities)
      .values({
        type: "task",
        subject: fill(rule.subject?.trim() || "Follow up on {deal_name}").trim(),
        body: notesHtml ? htmlToText(notesHtml) : null,
        bodyHtml: notesHtml,
        taskType: ["todo", "call", "email"].includes(rule.taskType) ? rule.taskType : "todo",
        priority: ["low", "medium", "high"].includes(rule.priority) ? rule.priority : "medium",
        dueAt,
        contactId: deal.contactId,
        dealId: deal.id,
        ownerId: senderId,
        occurredAt: now,
        metadata: meta,
      })
      .returning({ id: activities.id });
    let calErr: string | null = null;
    if (rule.calendar) await syncTaskCalendar(a!.id, true).catch((e) => (calErr = e instanceof Error ? e.message : String(e)));
    return { status: "done", detail: calErr ? `Task added; calendar: ${calErr}` : "Task added", activityId: a!.id };
  }

  if (!deal.contactId) return { status: "skipped", detail: "The deal has no contact", activityId: null };
  const [c] = await db.select().from(contacts).where(eq(contacts.id, deal.contactId));
  if (!c) return { status: "skipped", detail: "Contact not found", activityId: null };
  const [tpl] = rule.templateId ? await db.select().from(templates).where(eq(templates.id, rule.templateId)) : [];

  if (rule.action === "email") {
    if (!sender) throw new Error("The deal has no owner to send from.");
    if (!sender.gmailRefreshToken) throw new Error(`${sender.name} hasn't connected Gmail in Settings.`);
    const to = c.email?.trim().toLowerCase();
    if (!to || !EMAIL_RE.test(to)) return { status: "skipped", detail: "The contact has no email address", activityId: null };
    const subject = fill(tpl ? (tpl.subject ?? tpl.name) : (rule.subject ?? "")).trim();
    const raw = tpl ? tpl.body : textToHtml(rule.body ?? "");
    const bodyHtml = cleanEmailHtml(fill(raw, true)) ?? "";
    if (!subject) throw new Error("The email has no subject.");
    if (!htmlToText(bodyHtml).trim()) throw new Error("The email is empty.");
    const cc = (tpl?.cc ?? []).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_RE.test(e) && e !== to);
    const activityId = await deliverEmail(sender as User, {
      to: [to],
      cc,
      subject,
      bodyHtml,
      includeSignature: true,
      track: true,
      contactId: c.id,
      dealId: deal.id,
      extraMetadata: { ...meta, sentFrom: "automation", templateId: tpl?.id ?? null },
    });
    return { status: "done", detail: `Emailed ${to}`, activityId };
  }

  if (rule.action === "sms") {
    const to = c.phoneNormalized ?? normalizePhone(c.phone);
    if (!to || to.replace(/\D/g, "").length < 10) return { status: "skipped", detail: "The contact has no phone number", activityId: null };
    const content = fill(tpl ? tpl.body : (rule.body ?? "")).trim().slice(0, 1600);
    if (!content) throw new Error("The text is empty.");
    const inbox = pickDefaultInbox(await listQuoInboxes(), null, sender?.quoPhoneNumberId ?? null);
    if (!inbox) throw new Error("No Quo number to text from.");
    const sent = await sendQuoText({ from: inbox.id, to, content });
    await upsertQuoMessage(db, sent);
    const [a] = await db
      .update(activities)
      .set({
        ownerId: sender?.id ?? null,
        contactId: c.id,
        dealId: deal.id,
        metadata: sql`coalesce(${activities.metadata}, '{}'::jsonb) || ${JSON.stringify({ ...meta, sentFrom: "automation" })}::jsonb`,
        updatedAt: new Date(),
      })
      .where(eq(activities.externalId, `quo:sms:${sent.id}`))
      .returning({ id: activities.id });
    return { status: "done", detail: `Texted ${to}`, activityId: a?.id ?? null };
  }

  return { status: "skipped", detail: `Unknown action ${rule.action}`, activityId: null };
}

/** A typed message (plain text) as simple email HTML. */
function textToHtml(v: string) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
  return v
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** Recent runs for the Automations page. */
export async function recentAutomationRuns(limit = 25) {
  return db
    .select({
      id: automationRuns.id,
      automationId: automationRuns.automationId,
      status: automationRuns.status,
      detail: automationRuns.detail,
      at: automationRuns.at,
      dealId: automationRuns.dealId,
      dealName: deals.name,
      stageId: automationRuns.stageId,
    })
    .from(automationRuns)
    .innerJoin(deals, eq(automationRuns.dealId, deals.id))
    .orderBy(desc(automationRuns.at))
    .limit(limit);
}

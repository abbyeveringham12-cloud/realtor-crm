import { noFirstNameGroups } from "@brand";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Sequence, SequenceEnrollment, SequenceStep, User } from "@/db/schema";
import { deliverEmail, EMAIL_RE } from "@/lib/email-send";
import { fullName } from "@/lib/format";
import { gmailMessageIdHeader } from "@/lib/gmail";
import { cleanEmailHtml, cleanHtml, htmlToText } from "@/lib/html";
import { fillMergeFields, type MergeValues } from "@/lib/merge-fields";
import { normalizePhone } from "@/lib/phone";
import { upsertQuoMessage } from "@/lib/quo";
import { listQuoInboxes, sendQuoText, type QuoInbox } from "@/lib/quo-api";
import { pickDefaultInbox } from "@/lib/quo-defaults";
import { nextOpenTime, readSettings, startOfLocalDay, stepTime, type SequenceSettings } from "@/lib/sequence-schedule";

/**
 * The sequence engine. Runs from the sequences cron every few minutes (no one signed in):
 *  1. enrolls contacts whose deal just entered a trigger stage,
 *  2. stops anyone who replied (email or text), booked a meeting, or whose deal moved on or closed,
 *  3. runs the steps that are due: sends the email or text from the sender's Gmail / Quo number,
 *     or adds the task, then schedules the next step inside the send window.
 * Not a server action module: nothing here is callable from the browser directly.
 */

const { sequences, sequenceSteps, sequenceEnrollments: enrollments, sequenceEvents, activities, contacts, deals, stages, users } = schema;

export const LIVE = ["active", "paused", "approval"] as const;
export const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  paused: "Paused",
  approval: "Needs approval",
  finished: "Finished",
  stopped: "Stopped",
};
export const END_REASON: Record<string, string> = {
  replied: "Replied",
  booked: "Booked a meeting",
  stage: "Deal changed stage",
  won: "Deal won",
  lost: "Deal lost",
  manual: "Removed by hand",
  finished: "Finished all steps",
  error: "Couldn't send",
  deleted: "Step removed",
};
export const STEP_KIND_LABEL: Record<string, string> = { email: "Email", sms: "Text", task: "Task" };

const rows = <T,>(r: unknown) => (Array.isArray(r) ? (r as T[]) : ((r as { rows?: T[] }).rows ?? []));

// ---------------------------------------------------------------------------
// Enrolling
// ---------------------------------------------------------------------------

export type EnrollResult = { ok: true; id: string } | { ok: false; error: string };

/**
 * Put one contact into a sequence. The deal (theirs, else their latest open one) is used for {deal_name},
 * logging, and the stop-on-stage-change rule. The first step is scheduled for the next send window.
 */
export async function enrollContact(opts: {
  sequenceId: string;
  contactId: string;
  dealId?: string | null;
  senderId?: string | null;
  enrolledById?: string | null;
  source?: "manual" | "stage";
  now?: Date;
}): Promise<EnrollResult> {
  const now = opts.now ?? new Date();
  const [seq] = await db.select().from(sequences).where(eq(sequences.id, opts.sequenceId));
  if (!seq) return { ok: false, error: "Sequence not found" };
  const steps = await db.select().from(sequenceSteps).where(eq(sequenceSteps.sequenceId, seq.id)).orderBy(asc(sequenceSteps.position));
  if (!steps.length) return { ok: false, error: "This sequence has no steps yet." };
  const [c] = await db.select().from(contacts).where(eq(contacts.id, opts.contactId));
  if (!c) return { ok: false, error: "Contact not found" };
  const name = fullName(c) || "This contact";
  if (steps.some((s) => s.kind === "email") && !(c.email && EMAIL_RE.test(c.email.trim()))) return { ok: false, error: `${name} has no email address.` };
  if (steps.some((s) => s.kind === "sms") && (normalizePhone(c.phone) ?? "").replace(/\D/g, "").length < 10) return { ok: false, error: `${name} has no phone number for the text steps.` };

  // Their deal: the given one if it's theirs, else the most recent open one.
  const dealRows = await db
    .select({ id: deals.id, stageId: deals.stageId, ownerId: deals.ownerId, kind: stages.kind })
    .from(deals)
    .innerJoin(stages, eq(deals.stageId, stages.id))
    .where(eq(deals.contactId, c.id))
    .orderBy(desc(deals.updatedAt));
  const deal = dealRows.find((d) => d.id === opts.dealId) ?? dealRows.find((d) => d.kind === "open") ?? null;

  const senderId = opts.senderId ?? seq.senderId ?? deal?.ownerId ?? c.ownerId ?? opts.enrolledById ?? null;
  const settings = readSettings(seq.settings);
  const first = steps[0]!;
  const [row] = await db
    .insert(enrollments)
    .values({
      sequenceId: seq.id,
      contactId: c.id,
      dealId: deal?.id ?? null,
      stageId: deal?.stageId ?? null,
      senderId,
      enrolledById: opts.enrolledById ?? null,
      source: opts.source ?? "manual",
      status: "active",
      stepIndex: 0,
      nextRunAt: stepTime(now, first.delayDays, first.delayHours, settings),
      enrolledAt: now,
    })
    .onConflictDoNothing()
    .returning({ id: enrollments.id });
  if (!row) return { ok: false, error: `${name} is already in this sequence.` };
  await logEvent(row.id, seq.id, null, "enrolled", opts.source === "stage" ? "Deal entered a trigger stage" : null);
  return { ok: true, id: row.id };
}

/** Deals that entered a trigger stage since the sequence's triggers were set: enroll their contacts (once per stage entry). */
async function autoEnroll(now: Date) {
  const found = rows<{ sequence_id: string; contact_id: string; deal_id: string; owner_id: string | null }>(
    await db.execute(sql`
      select distinct on (s.id, d.contact_id) s.id as sequence_id, d.contact_id, d.id as deal_id, d.owner_id
      from ${sequences} s
      join ${schema.stageHistory} h on h.stage_id::text = any(s.trigger_stage_ids)
        and h.entered_at >= s.triggers_since and h.entered_at > ${new Date(now.getTime() - 7 * 86400_000).toISOString()} and h.exited_at is null
      join ${deals} d on d.id = h.deal_id and d.stage_id = h.stage_id and d.contact_id is not null
      where s.active
        and not exists (select 1 from ${enrollments} e where e.sequence_id = s.id and e.contact_id = d.contact_id
          and (e.status in ('active', 'paused', 'approval') or (e.deal_id = d.id and e.enrolled_at >= h.entered_at)))
      order by s.id, d.contact_id, h.entered_at desc
      limit 50`),
  );
  let enrolled = 0;
  const errors: string[] = [];
  for (const f of found) {
    const r = await enrollContact({ sequenceId: f.sequence_id, contactId: f.contact_id, dealId: f.deal_id, source: "stage", now });
    if (r.ok) enrolled++;
    else {
      errors.push(r.error);
      // Remember the miss so it isn't tried again every run.
      await db
        .insert(enrollments)
        .values({ sequenceId: f.sequence_id, contactId: f.contact_id, dealId: f.deal_id, source: "stage", status: "stopped", endReason: "error", lastError: r.error, endedAt: now, enrolledAt: now })
        .onConflictDoNothing();
    }
  }
  return { enrolled, errors };
}

// ---------------------------------------------------------------------------
// Auto-stop
// ---------------------------------------------------------------------------

/** Live enrollments that should stop, with the reason. Replies and bookings count from the moment they enrolled. */
async function findStops() {
  return rows<{ id: string; reason: string }>(
    await db.execute(sql`
      select e.id,
        case
          when coalesce((s.settings->>'stopOnReply')::boolean, true) and exists (
            select 1 from ${activities} a where a.contact_id = e.contact_id and a.type in ('email', 'sms')
              and a.direction = 'INBOUND' and a.occurred_at > e.enrolled_at) then 'replied'
          when coalesce((s.settings->>'stopOnMeeting')::boolean, true) and exists (
            select 1 from ${activities} a where a.contact_id = e.contact_id and a.type = 'meeting'
              and a.created_at > e.enrolled_at and (a.metadata->>'booked' = 'true' or a.external_id like 'gcal:%')) then 'booked'
          when coalesce((s.settings->>'stopOnClosed')::boolean, true) and st.kind in ('won', 'lost') and d.stage_id is distinct from e.stage_id then st.kind::text
          when coalesce((s.settings->>'stopOnStageChange')::boolean, true) and e.stage_id is not null and d.id is not null and d.stage_id <> e.stage_id then 'stage'
        end as reason
      from ${enrollments} e
      join ${sequences} s on s.id = e.sequence_id
      left join ${deals} d on d.id = e.deal_id
      left join ${stages} st on st.id = d.stage_id
      where e.status in ('active', 'paused', 'approval')`),
  ).filter((r) => r.reason);
}

/** End an enrollment: no more steps, and any approval task it left open is closed. */
export async function endEnrollment(id: string, reason: string, now = new Date()) {
  const [e] = await db
    .update(enrollments)
    .set({ status: reason === "finished" ? "finished" : "stopped", endReason: reason, endedAt: now, nextRunAt: null, updatedAt: now })
    .where(and(eq(enrollments.id, id), inArray(enrollments.status, [...LIVE])))
    .returning();
  if (!e) return false;
  // Credit the stop to the last step that ran (for "replied after step 2" stats).
  const [last] = await db
    .select({ stepId: sequenceEvents.stepId })
    .from(sequenceEvents)
    .where(and(eq(sequenceEvents.enrollmentId, id), inArray(sequenceEvents.event, ["sent", "task"])))
    .orderBy(desc(sequenceEvents.at))
    .limit(1);
  await logEvent(id, e.sequenceId, last?.stepId ?? null, reason === "finished" ? "finished" : "stopped", reason);
  await closeApprovalTasks(id, now);
  return true;
}

async function closeApprovalTasks(enrollmentId: string, now: Date) {
  await db
    .update(activities)
    .set({ completedAt: now, updatedAt: now })
    .where(and(eq(activities.type, "task"), sql`${activities.completedAt} is null`, sql`${activities.metadata}->>'approvalFor' = ${enrollmentId}`));
}

// ---------------------------------------------------------------------------
// Running steps
// ---------------------------------------------------------------------------

async function logEvent(enrollmentId: string, sequenceId: string, stepId: string | null, event: string, detail: string | null = null, activityId: string | null = null) {
  await db.insert(sequenceEvents).values({ enrollmentId, sequenceId, stepId, event, detail, activityId });
}

/** Merge values for a contact. Contacts in a noFirstNameGroups group (brand.config.ts) get no first name (the fallback, e.g. "there", is used). */
export async function sequenceMerge(contactId: string, dealId: string | null, sender: Pick<User, "name"> | null): Promise<MergeValues | null> {
  const [c] = await db.select().from(contacts).where(eq(contacts.id, contactId));
  if (!c) return null;
  const [deal] = dealId ? await db.select({ name: deals.name }).from(deals).where(eq(deals.id, dealId)) : [];
  const investor = c.groups.some((g) => noFirstNameGroups.includes(g));
  return {
    first_name: investor ? null : c.firstName,
    last_name: c.lastName,
    full_name: investor ? null : [c.firstName, c.lastName].filter(Boolean).join(" "),
    email: c.email,
    phone: c.phone,
    city: c.city,
    deal_name: deal?.name,
    my_first_name: sender?.name.split(/\s+/)[0],
    my_name: sender?.name,
  };
}

let inboxCache: { at: number; inboxes: QuoInbox[] } | null = null;
async function inboxFor(ownId: string | null) {
  if (!inboxCache || Date.now() - inboxCache.at > 5 * 60_000) inboxCache = { at: Date.now(), inboxes: await listQuoInboxes() };
  const inbox = pickDefaultInbox(inboxCache.inboxes, null, ownId);
  if (!inbox) throw new Error("No Quo number to text from.");
  return inbox.id;
}

type Loaded = { e: SequenceEnrollment; seq: Sequence; steps: SequenceStep[]; settings: SequenceSettings };

async function load(enrollmentId: string): Promise<Loaded | null> {
  const [e] = await db.select().from(enrollments).where(eq(enrollments.id, enrollmentId));
  if (!e) return null;
  const [seq] = await db.select().from(sequences).where(eq(sequences.id, e.sequenceId));
  if (!seq) return null;
  const steps = await db.select().from(sequenceSteps).where(eq(sequenceSteps.sequenceId, seq.id)).orderBy(asc(sequenceSteps.position));
  return { e, seq, steps, settings: readSettings(seq.settings) };
}

/** How many emails and texts this sequence has sent today (its time zone), for the daily limit. */
async function sentToday(sequenceId: string, s: SequenceSettings, now: Date) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(sequenceEvents)
    .where(and(eq(sequenceEvents.sequenceId, sequenceId), eq(sequenceEvents.event, "sent"), sql`${sequenceEvents.at} >= ${startOfLocalDay(now, s.timeZone).toISOString()}`));
  return Number(r?.n ?? 0);
}

/**
 * Run the enrollment's current step. `approved` = someone pressed Approve on a step that needs it.
 * Returns what happened, for the cron log.
 */
export async function runStep(enrollmentId: string, opts: { approved?: boolean; now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const l = await load(enrollmentId);
  if (!l) return "gone";
  const { e, seq, steps, settings } = l;
  if (e.status !== "active" && !(e.status === "approval" && opts.approved)) return "not active";
  const step = steps[e.stepIndex];
  if (!step) {
    await endEnrollment(e.id, "finished", now);
    return "finished";
  }

  if (!opts.approved) {
    // Outside the send window (a run that slipped past it): wait for the next one.
    const open = nextOpenTime(now, settings);
    if (open.getTime() - now.getTime() > 60_000) {
      await db.update(enrollments).set({ nextRunAt: open, updatedAt: now }).where(eq(enrollments.id, e.id));
      return "waiting for send window";
    }
    // Daily limit reached: try again when the next day's window opens.
    if (step.kind !== "task" && settings.dailyLimit && (await sentToday(seq.id, settings, now)) >= settings.dailyLimit) {
      const tomorrow = nextOpenTime(new Date(startOfLocalDay(now, settings.timeZone).getTime() + 26 * 3600_000), settings);
      await db.update(enrollments).set({ nextRunAt: tomorrow, updatedAt: now }).where(eq(enrollments.id, e.id));
      return "daily limit";
    }
    // Needs a person to approve it first.
    if (step.approval) {
      await db.update(enrollments).set({ status: "approval", nextRunAt: null, updatedAt: now }).where(eq(enrollments.id, e.id));
      const [c] = await db.select().from(contacts).where(eq(contacts.id, e.contactId));
      await db.insert(activities).values({
        type: "task",
        subject: `Approve ${STEP_KIND_LABEL[step.kind]?.toLowerCase() ?? "step"} ${e.stepIndex + 1} of "${seq.name}" for ${c ? fullName(c) : "contact"}`,
        body: "This sequence step is waiting for approval. Open Templates > Sequences (or the contact) to approve or skip it.",
        taskType: step.kind === "sms" ? "todo" : step.kind === "email" ? "email" : "todo",
        priority: "medium",
        dueAt: now,
        reminderAt: settings.taskEmails ? now : null,
        contactId: e.contactId,
        dealId: e.dealId,
        ownerId: e.senderId ?? seq.ownerId,
        occurredAt: now,
        metadata: { source: "sequence-approval", approvalFor: e.id, sequence: { id: seq.id, name: seq.name, step: e.stepIndex + 1 } },
      });
      await logEvent(e.id, seq.id, step.id, "approval");
      return "waiting for approval";
    }
  }

  try {
    const [sender] = e.senderId ? await db.select().from(users).where(eq(users.id, e.senderId)) : [];
    const merge = await sequenceMerge(e.contactId, e.dealId, sender ?? null);
    if (!merge) throw new Error("Contact not found");
    const seqMeta = { id: seq.id, name: seq.name, enrollmentId: e.id, stepId: step.id, step: e.stepIndex + 1, steps: steps.length };
    let activityId: string | null = null;
    let event = "sent";
    const patch: Partial<typeof enrollments.$inferInsert> = {};

    if (step.kind === "email") {
      if (!sender?.gmailRefreshToken) throw new Error("The sender hasn't connected Gmail. Connect it in Settings.");
      const [c] = await db.select({ email: contacts.email }).from(contacts).where(eq(contacts.id, e.contactId));
      const to = c?.email?.trim().toLowerCase();
      if (!to || !EMAIL_RE.test(to)) throw new Error("No email address");
      const threaded = step.sameThread && !!e.threadId && !!e.threadSubject;
      const typedSubject = fillMergeFields(step.subject ?? "", merge).trim();
      const subject = threaded && !typedSubject ? `Re: ${e.threadSubject!.replace(/^re:\s*/i, "")}` : typedSubject || e.threadSubject || seq.name;
      const bodyHtml = cleanEmailHtml(fillMergeFields(step.body, merge, { html: true })) ?? "";
      if (!htmlToText(bodyHtml).trim()) throw new Error("This email step is empty.");
      activityId = await deliverEmail(sender, {
        to: [to],
        subject,
        bodyHtml,
        includeSignature: true,
        track: settings.track,
        contactId: e.contactId,
        dealId: e.dealId,
        thread: threaded ? { threadId: e.threadId!, inReplyTo: e.lastMessageId } : null,
        extraMetadata: { sentFrom: "sequence", templateId: step.templateId, sequence: seqMeta },
      });
      const [a] = await db.select({ externalId: activities.externalId, metadata: activities.metadata }).from(activities).where(eq(activities.id, activityId));
      const gmailId = a?.externalId?.replace(/^gmail:/, "") ?? null;
      const threadId = (a?.metadata?.threadId as string | null | undefined) ?? null;
      if (threadId && (!e.threadId || threaded)) {
        patch.threadId = threadId;
        patch.threadSubject = e.threadSubject && threaded ? e.threadSubject : subject;
        patch.lastMessageId = gmailId ? await gmailMessageIdHeader(sender, gmailId).catch(() => null) : null;
      }
    } else if (step.kind === "sms") {
      const [c] = await db.select().from(contacts).where(eq(contacts.id, e.contactId));
      const to = c?.phoneNormalized ?? normalizePhone(c?.phone);
      if (!to || to.replace(/\D/g, "").length < 10) throw new Error("No phone number");
      const content = fillMergeFields(step.body, merge).trim().slice(0, 1600);
      if (!content) throw new Error("This text step is empty.");
      const sent = await sendQuoText({ from: await inboxFor(sender?.quoPhoneNumberId ?? null), to, content });
      await upsertQuoMessage(db, sent);
      const [a] = await db
        .update(activities)
        .set({
          ownerId: sender?.id ?? null,
          contactId: e.contactId,
          dealId: e.dealId,
          metadata: sql`coalesce(${activities.metadata}, '{}'::jsonb) || ${JSON.stringify({ sentFrom: "sequence", sequence: seqMeta })}::jsonb`,
          updatedAt: now,
        })
        .where(eq(activities.externalId, `quo:sms:${sent.id}`))
        .returning({ id: activities.id });
      activityId = a?.id ?? null;
    } else {
      event = "task";
      const subject = fillMergeFields(step.subject?.trim() || "Follow up with {full_name|this contact}", merge).trim();
      const notesHtml = step.body ? cleanHtml(fillMergeFields(step.body, merge, { html: true })) : null;
      const [a] = await db
        .insert(activities)
        .values({
          type: "task",
          subject,
          body: notesHtml ? htmlToText(notesHtml) : null,
          bodyHtml: notesHtml,
          taskType: ["todo", "call", "email"].includes(step.taskType ?? "") ? step.taskType : "todo",
          priority: ["low", "medium", "high"].includes(step.taskPriority ?? "") ? step.taskPriority : "medium",
          dueAt: now,
          reminderAt: settings.taskEmails ? now : null,
          contactId: e.contactId,
          dealId: e.dealId,
          ownerId: e.senderId ?? seq.ownerId,
          occurredAt: now,
          metadata: { source: "sequence", sequence: seqMeta },
        })
        .returning({ id: activities.id });
      activityId = a?.id ?? null;
    }

    await logEvent(e.id, seq.id, step.id, event, opts.approved ? "approved" : null, activityId);
    await closeApprovalTasks(e.id, now);
    const next = steps[e.stepIndex + 1];
    if (!next) {
      await db.update(enrollments).set({ ...patch, stepIndex: e.stepIndex + 1, lastStepAt: now, lastError: null, status: "active", updatedAt: now }).where(eq(enrollments.id, e.id));
      await endEnrollment(e.id, "finished", now);
      return `${event}; finished`;
    }
    await db
      .update(enrollments)
      .set({
        ...patch,
        status: "active",
        stepIndex: e.stepIndex + 1,
        lastStepAt: now,
        lastError: null,
        nextRunAt: stepTime(now, next.delayDays, next.delayHours, settings),
        updatedAt: now,
      })
      .where(eq(enrollments.id, e.id));
    return event;
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await logEvent(e.id, seq.id, step.id, "failed", error);
    const [f] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(sequenceEvents)
      .where(and(eq(sequenceEvents.enrollmentId, e.id), eq(sequenceEvents.stepId, step.id), eq(sequenceEvents.event, "failed")));
    if (Number(f?.n ?? 0) >= 3) {
      await db.update(enrollments).set({ lastError: error, status: "active" }).where(eq(enrollments.id, e.id));
      await endEnrollment(e.id, "error", now);
    } else if (opts.approved) {
      // Approved by hand: leave it waiting for approval so they can fix the problem and press Approve again.
      await db.update(enrollments).set({ lastError: error, status: "approval", nextRunAt: null, updatedAt: now }).where(eq(enrollments.id, e.id));
    } else {
      // Try again in an hour (inside the send window).
      await db
        .update(enrollments)
        .set({ lastError: error, status: "active", nextRunAt: nextOpenTime(new Date(now.getTime() + 3600_000), settings), updatedAt: now })
        .where(eq(enrollments.id, e.id));
    }
    throw err;
  }
}

/** Cron: enroll, stop, then run the due steps. Each due row is claimed first so two runs never send it twice. */
export async function runSequences(now = new Date(), limit = 25) {
  const errors: string[] = [];
  const auto = await autoEnroll(now).catch((e) => {
    errors.push(`auto-enroll: ${e instanceof Error ? e.message : e}`);
    return { enrolled: 0, errors: [] as string[] };
  });
  let stopped = 0;
  for (const s of await findStops()) if (await endEnrollment(s.id, s.reason, now)) stopped++;

  const claimed = rows<{ id: string }>(
    await db.execute(sql`
      update ${enrollments} set next_run_at = ${new Date(now.getTime() + 15 * 60_000).toISOString()}, updated_at = ${now.toISOString()}
      where id in (
        select e.id from ${enrollments} e join ${sequences} s on s.id = e.sequence_id
        where e.status = 'active' and s.active and e.next_run_at <= ${now.toISOString()}
        order by e.next_run_at limit ${limit} for update of e skip locked
      )
      returning id`),
  );
  let ran = 0;
  for (const { id } of claimed) {
    try {
      await runStep(id, { now });
      ran++;
    } catch (e) {
      errors.push(`${id}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return { enrolled: auto.enrolled, stopped, ran, errors };
}

// ---------------------------------------------------------------------------
// Reading (pages)
// ---------------------------------------------------------------------------

export async function listSequences() {
  const list = await db.select().from(sequences).orderBy(asc(sequences.name));
  const counts = rows<{ sequence_id: string; live: number; total: number; approval: number }>(
    await db.execute(sql`select sequence_id, count(*) filter (where status in ('active','paused','approval'))::int as live,
      count(*) filter (where status = 'approval')::int as approval, count(*)::int as total from ${enrollments} group by sequence_id`),
  );
  const steps = rows<{ sequence_id: string; n: number; kinds: string[] }>(
    await db.execute(sql`select sequence_id, count(*)::int as n, array_agg(kind order by position) as kinds from ${sequenceSteps} group by sequence_id`),
  );
  return list.map((s) => {
    const c = counts.find((x) => x.sequence_id === s.id);
    const st = steps.find((x) => x.sequence_id === s.id);
    return { ...s, live: Number(c?.live ?? 0), approval: Number(c?.approval ?? 0), total: Number(c?.total ?? 0), stepCount: Number(st?.n ?? 0), kinds: st?.kinds ?? [] };
  });
}

export async function getSequenceSteps(sequenceId: string) {
  return db.select().from(sequenceSteps).where(eq(sequenceSteps.sequenceId, sequenceId)).orderBy(asc(sequenceSteps.position));
}

/** Per step: how many went out, were opened, clicked, and how many people replied or booked after it. */
export async function stepStats(sequenceId: string) {
  const r = rows<{ step_id: string; sent: number; opened: number; clicked: number; replied: number; booked: number; failed: number }>(
    await db.execute(sql`
      select ev.step_id,
        count(*) filter (where ev.event in ('sent', 'task'))::int as sent,
        count(*) filter (where ev.event = 'sent' and coalesce((a.metadata->>'opens')::int, 0) > 0)::int as opened,
        count(*) filter (where ev.event = 'sent' and jsonb_array_length(coalesce(a.metadata->'clicks', '[]'::jsonb)) > 0)::int as clicked,
        count(*) filter (where ev.event = 'stopped' and ev.detail = 'replied')::int as replied,
        count(*) filter (where ev.event = 'stopped' and ev.detail = 'booked')::int as booked,
        count(*) filter (where ev.event = 'failed')::int as failed
      from ${sequenceEvents} ev left join ${activities} a on a.id = ev.activity_id
      where ev.sequence_id = ${sequenceId} and ev.step_id is not null
      group by ev.step_id`),
  );
  return Object.fromEntries(r.map((x) => [x.step_id, { sent: +x.sent, opened: +x.opened, clicked: +x.clicked, replied: +x.replied, booked: +x.booked, failed: +x.failed }]));
}

export type EnrollmentRow = {
  id: string;
  sequenceId: string;
  sequenceName: string;
  contactId: string;
  contactName: string;
  dealId: string | null;
  dealName: string | null;
  status: string;
  stepIndex: number;
  stepCount: number;
  nextKind: string | null;
  nextRunAt: string | null;
  enrolledAt: string;
  endedAt: string | null;
  endReason: string | null;
  lastError: string | null;
  source: string;
  senderName: string | null;
};

/** Enrollments for a sequence, a contact or a deal (newest first). */
export async function listEnrollments(where: { sequenceId?: string; contactId?: string; dealId?: string; status?: string[] }, limit = 200): Promise<EnrollmentRow[]> {
  const conds = [
    where.sequenceId ? eq(enrollments.sequenceId, where.sequenceId) : undefined,
    where.contactId ? eq(enrollments.contactId, where.contactId) : undefined,
    where.dealId ? eq(enrollments.dealId, where.dealId) : undefined,
    where.status?.length ? inArray(enrollments.status, where.status) : undefined,
  ].filter(Boolean);
  const r = await db
    .select({
      e: enrollments,
      seqName: sequences.name,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
      email: contacts.email,
      dealName: deals.name,
      senderName: users.name,
      stepCount: sql<number>`(select count(*)::int from ${sequenceSteps} x where x.sequence_id = ${enrollments.sequenceId})`,
      nextKind: sql<string | null>`(select kind from ${sequenceSteps} x where x.sequence_id = ${enrollments.sequenceId} order by position offset ${enrollments.stepIndex} limit 1)`,
    })
    .from(enrollments)
    .innerJoin(sequences, eq(sequences.id, enrollments.sequenceId))
    .innerJoin(contacts, eq(contacts.id, enrollments.contactId))
    .leftJoin(deals, eq(deals.id, enrollments.dealId))
    .leftJoin(users, eq(users.id, enrollments.senderId))
    .where(and(...conds))
    .orderBy(sql`case when ${enrollments.status} in ('approval','active','paused') then 0 else 1 end`, desc(enrollments.enrolledAt))
    .limit(limit);
  return r.map(({ e, ...x }) => ({
    id: e.id,
    sequenceId: e.sequenceId,
    sequenceName: x.seqName,
    contactId: e.contactId,
    contactName: fullName({ firstName: x.firstName, lastName: x.lastName, email: x.email }) || "(no name)",
    dealId: e.dealId,
    dealName: x.dealName,
    status: e.status,
    stepIndex: e.stepIndex,
    stepCount: Number(x.stepCount),
    nextKind: x.nextKind,
    nextRunAt: e.nextRunAt?.toISOString() ?? null,
    enrolledAt: e.enrolledAt.toISOString(),
    endedAt: e.endedAt?.toISOString() ?? null,
    endReason: e.endReason,
    lastError: e.lastError,
    source: e.source,
    senderName: x.senderName,
  }));
}

/** Steps waiting for approval, with a preview of what will go out. */
export async function approvalQueue(limit = 50) {
  const list = await listEnrollments({ status: ["approval"] }, limit);
  const out = [];
  for (const r of list) {
    const [step] = await db.select().from(sequenceSteps).where(eq(sequenceSteps.sequenceId, r.sequenceId)).orderBy(asc(sequenceSteps.position)).offset(r.stepIndex).limit(1);
    if (!step) continue;
    const [e] = await db.select({ senderId: enrollments.senderId, threadSubject: enrollments.threadSubject }).from(enrollments).where(eq(enrollments.id, r.id));
    const [sender] = e?.senderId ? await db.select({ name: users.name }).from(users).where(eq(users.id, e.senderId)) : [];
    const merge = (await sequenceMerge(r.contactId, r.dealId, sender ?? null)) ?? {};
    const subject = step.kind === "email" ? fillMergeFields(step.subject ?? "", merge).trim() || (e?.threadSubject ? `Re: ${e.threadSubject}` : "") : fillMergeFields(step.subject ?? "", merge);
    const body = step.kind === "sms" ? fillMergeFields(step.body, merge) : htmlToText(fillMergeFields(step.body, merge, { html: true }));
    out.push({ ...r, kind: step.kind, subject, preview: body.slice(0, 400) });
  }
  return out;
}

/** Active sequences, for the Enroll menus. */
export async function activeSequenceOptions() {
  return db.select({ id: sequences.id, name: sequences.name }).from(sequences).where(eq(sequences.active, true)).orderBy(asc(sequences.name));
}

/** Template id -> names of the sequences whose steps use it (shown on the template pages). */
export async function sequencesByTemplate() {
  const r = await db
    .selectDistinct({ templateId: sequenceSteps.templateId, id: sequences.id, name: sequences.name })
    .from(sequenceSteps)
    .innerJoin(sequences, eq(sequences.id, sequenceSteps.sequenceId))
    .where(isNotNull(sequenceSteps.templateId));
  const map: Record<string, { id: string; name: string }[]> = {};
  for (const x of r) (map[x.templateId!] ??= []).push({ id: x.id, name: x.name });
  return map;
}


"use server";

import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { cleanEmailHtml, cleanHtml } from "@/lib/html";
import { endEnrollment, enrollContact, LIVE, runStep } from "@/lib/sequences";
import { nextOpenTime, readSettings } from "@/lib/sequence-schedule";
import { currentUser } from "@/lib/session";

/** Browser-callable actions for sequences: save, enroll, pause/resume, remove, approve. */

const { sequences, sequenceSteps, sequenceEnrollments: enrollments, sequenceEvents } = schema;
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function requireUser() {
  const user = await currentUser();
  if (!user) throw new Error("Not signed in");
  return user;
}

const fail = (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "Something went wrong" });

function refresh(contactId?: string | null, dealId?: string | null) {
  revalidatePath("/templates/sequences");
  if (contactId) revalidatePath(`/contacts/${contactId}`);
  if (dealId) revalidatePath(`/deals/${dealId}`);
}

const stepSchema = z.object({
  id: z.string().nullable(),
  kind: z.enum(["email", "sms", "task"]),
  delayDays: z.number().int().min(0).max(365),
  delayHours: z.number().int().min(0).max(23),
  sameThread: z.boolean(),
  subject: z.string().max(300).nullable(),
  body: z.string().max(200_000),
  templateId: z.string().nullable(),
  taskType: z.string().nullable(),
  taskPriority: z.string().nullable(),
  approval: z.boolean(),
});

const sequenceSchema = z.object({
  id: z.string().nullable(),
  name: z.string().trim().min(1, "Give the sequence a name.").max(120),
  description: z.string().max(1000).nullable(),
  active: z.boolean(),
  triggerStageIds: z.array(z.uuid()).max(30),
  senderId: z.uuid().nullable(),
  settings: z.record(z.string(), z.unknown()),
  steps: z.array(stepSchema).max(30),
});

export type SequenceInput = z.infer<typeof sequenceSchema>;

/** Create or update a sequence and its steps (steps keep their ids so stats and people in progress carry over). */
export async function saveSequence(input: SequenceInput): Promise<Result<{ id: string }>> {
  try {
    const user = await requireUser();
    const data = sequenceSchema.parse(input);
    const isId = (v: string | null): v is string => !!v && z.uuid().safeParse(v).success;
    const settings = readSettings(data.settings);
    const now = new Date();
    const id = await db.transaction(async (tx) => {
      let seqId = isId(data.id) ? data.id : null;
      const values = { name: data.name, description: data.description?.trim() || null, active: data.active, triggerStageIds: data.triggerStageIds, senderId: data.senderId, settings, updatedAt: now };
      if (seqId) {
        const [old] = await tx.select().from(sequences).where(eq(sequences.id, seqId));
        if (!old) throw new Error("Sequence not found");
        // New trigger stages (or switching it on) only catch deals that enter from now on.
        const added = data.triggerStageIds.some((s) => !old.triggerStageIds.includes(s));
        await tx
          .update(sequences)
          .set({ ...values, ...(added || (data.active && !old.active) ? { triggersSince: now } : {}) })
          .where(eq(sequences.id, seqId));
      } else {
        const [row] = await tx.insert(sequences).values({ ...values, ownerId: user.id, triggersSince: now }).returning({ id: sequences.id });
        seqId = row!.id;
      }
      const existing = await tx.select({ id: sequenceSteps.id }).from(sequenceSteps).where(eq(sequenceSteps.sequenceId, seqId));
      const keep: string[] = [];
      for (const [i, st] of data.steps.entries()) {
        const body = st.kind === "email" ? (cleanEmailHtml(st.body) ?? "") : st.kind === "task" ? (cleanHtml(st.body) ?? "") : st.body.trim();
        const v = {
          sequenceId: seqId,
          position: i,
          kind: st.kind,
          delayDays: st.delayDays,
          delayHours: st.delayHours,
          sameThread: st.sameThread,
          subject: st.subject?.trim() || null,
          body,
          templateId: isId(st.templateId) ? st.templateId : null,
          taskType: st.kind === "task" ? (st.taskType ?? "todo") : null,
          taskPriority: st.kind === "task" ? (st.taskPriority ?? "medium") : null,
          approval: st.approval,
          updatedAt: now,
        };
        if (isId(st.id) && existing.some((x) => x.id === st.id)) {
          await tx.update(sequenceSteps).set(v).where(eq(sequenceSteps.id, st.id));
          keep.push(st.id);
        } else {
          const [row] = await tx.insert(sequenceSteps).values(v).returning({ id: sequenceSteps.id });
          keep.push(row!.id);
        }
      }
      await tx.delete(sequenceSteps).where(and(eq(sequenceSteps.sequenceId, seqId), keep.length ? notInArray(sequenceSteps.id, keep) : sql`true`));
      return seqId;
    });
    // People past the (new) last step are done.
    const count = data.steps.length;
    const over = await db
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(and(eq(enrollments.sequenceId, id), inArray(enrollments.status, [...LIVE]), sql`${enrollments.stepIndex} >= ${count}`));
    for (const o of over) await endEnrollment(o.id, "finished");
    refresh();
    return { ok: true, id };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteSequence(id: string): Promise<Result> {
  try {
    await requireUser();
    await db.delete(sequences).where(eq(sequences.id, id));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Copy a sequence (steps and settings), switched off, so it can be changed without touching the original. */
export async function duplicateSequence(id: string): Promise<Result<{ id: string }>> {
  try {
    const user = await requireUser();
    const [s] = await db.select().from(sequences).where(eq(sequences.id, id));
    if (!s) return { ok: false, error: "Sequence not found" };
    const steps = await db.select().from(sequenceSteps).where(eq(sequenceSteps.sequenceId, id));
    const [row] = await db
      .insert(sequences)
      .values({ name: `${s.name} (copy)`, description: s.description, active: false, triggerStageIds: s.triggerStageIds, settings: s.settings, senderId: s.senderId, ownerId: user.id })
      .returning({ id: sequences.id });
    if (steps.length) await db.insert(sequenceSteps).values(steps.map(({ id: _id, createdAt: _c, updatedAt: _u, ...st }) => ({ ...st, sequenceId: row!.id })));
    refresh();
    return { ok: true, id: row!.id };
  } catch (e) {
    return fail(e);
  }
}

/** Enroll one contact (from a contact or deal page). */
export async function enrollOne(input: { sequenceId: string; contactId: string; dealId?: string | null }): Promise<Result> {
  try {
    const user = await requireUser();
    const r = await enrollContact({ ...input, enrolledById: user.id, senderId: user.gmailRefreshToken ? user.id : null });
    if (!r.ok) return r;
    refresh(input.contactId, input.dealId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Enroll many contacts from the sequence page (the browser sends them in small batches). */
export async function enrollMany(sequenceId: string, people: { contactId: string; dealId?: string | null }[]): Promise<Result<{ enrolled: number; skipped: { contactId: string; reason: string }[] }>> {
  try {
    const user = await requireUser();
    let enrolled = 0;
    const skipped: { contactId: string; reason: string }[] = [];
    for (const p of people.slice(0, 50)) {
      if (!z.uuid().safeParse(p.contactId).success) continue;
      const r = await enrollContact({ sequenceId, contactId: p.contactId, dealId: p.dealId, enrolledById: user.id, senderId: user.gmailRefreshToken ? user.id : null });
      if (r.ok) enrolled++;
      else skipped.push({ contactId: p.contactId, reason: r.error });
    }
    refresh();
    return { ok: true, enrolled, skipped };
  } catch (e) {
    return fail(e);
  }
}

async function enrollmentOf(id: string) {
  const [e] = await db.select().from(enrollments).where(eq(enrollments.id, id));
  if (!e) throw new Error("Not found. Refresh the page.");
  return e;
}

export async function pauseEnrollment(id: string): Promise<Result> {
  try {
    await requireUser();
    const e = await enrollmentOf(id);
    if (e.status !== "active") return { ok: false, error: "Only an active enrollment can be paused." };
    await db.update(enrollments).set({ status: "paused", pausedAt: new Date(), updatedAt: new Date() }).where(eq(enrollments.id, id));
    refresh(e.contactId, e.dealId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Resume: a step that came due while paused goes out in the next send window. */
export async function resumeEnrollment(id: string): Promise<Result> {
  try {
    await requireUser();
    const e = await enrollmentOf(id);
    if (e.status !== "paused") return { ok: false, error: "This enrollment isn't paused." };
    const [seq] = await db.select().from(sequences).where(eq(sequences.id, e.sequenceId));
    const now = new Date();
    const due = e.nextRunAt && e.nextRunAt > now ? e.nextRunAt : nextOpenTime(now, readSettings(seq?.settings));
    await db.update(enrollments).set({ status: "active", pausedAt: null, nextRunAt: due, updatedAt: now }).where(eq(enrollments.id, id));
    refresh(e.contactId, e.dealId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function unenroll(id: string): Promise<Result> {
  try {
    await requireUser();
    const e = await enrollmentOf(id);
    await endEnrollment(id, "manual");
    refresh(e.contactId, e.dealId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Approve a step that's waiting: it goes out now (from the sequence's sender). */
export async function approveStep(id: string): Promise<Result> {
  try {
    await requireUser();
    const e = await enrollmentOf(id);
    if (e.status !== "approval") return { ok: false, error: "This step isn't waiting for approval anymore." };
    await runStep(id, { approved: true });
    refresh(e.contactId, e.dealId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Skip a step that's waiting for approval: move on to the next one (or finish). */
export async function skipStep(id: string): Promise<Result> {
  try {
    await requireUser();
    const e = await enrollmentOf(id);
    if (e.status !== "approval") return { ok: false, error: "This step isn't waiting for approval anymore." };
    const [seq] = await db.select().from(sequences).where(eq(sequences.id, e.sequenceId));
    const steps = await db.select().from(sequenceSteps).where(eq(sequenceSteps.sequenceId, e.sequenceId)).orderBy(sequenceSteps.position);
    const now = new Date();
    await db.insert(sequenceEvents).values({ enrollmentId: id, sequenceId: e.sequenceId, stepId: steps[e.stepIndex]?.id ?? null, event: "skipped" });
    const next = steps[e.stepIndex + 1];
    await db
      .update(enrollments)
      .set({ status: "active", stepIndex: e.stepIndex + 1, nextRunAt: next ? nextOpenTime(now, readSettings(seq?.settings)) : null, updatedAt: now })
      .where(eq(enrollments.id, id));
    if (!next) await endEnrollment(id, "finished", now);
    await db
      .update(schema.activities)
      .set({ completedAt: now, updatedAt: now })
      .where(and(eq(schema.activities.type, "task"), sql`${schema.activities.completedAt} is null`, sql`${schema.activities.metadata}->>'approvalFor' = ${id}`));
    refresh(e.contactId, e.dealId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

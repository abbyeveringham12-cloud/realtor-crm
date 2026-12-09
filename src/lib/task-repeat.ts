import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

const { activities } = schema;

/** Repeat rule "<n>:<unit>" on a task. */
export const REPEAT = /^([1-9]\d?):(day|week|month|year)$/;

function addInterval(d: Date, rule: string) {
  const [, n, unit] = rule.match(REPEAT) ?? [];
  const k = Number(n);
  const out = new Date(d);
  if (unit === "day") out.setDate(out.getDate() + k);
  else if (unit === "week") out.setDate(out.getDate() + 7 * k);
  else if (unit === "month") out.setMonth(out.getMonth() + k);
  else if (unit === "year") out.setFullYear(out.getFullYear() + k);
  return out;
}

/**
 * Tick a task off (or reopen it). Completing a repeating task schedules the next one (once, even if it's
 * reopened and completed again). Used by the CRM's checkbox and by AI assistants.
 */
export async function setTaskDone(t: typeof activities.$inferSelect, completing: boolean) {
  const meta = (t.metadata ?? {}) as Record<string, unknown>;
  let nextId = typeof meta.nextTaskId === "string" ? meta.nextTaskId : null;
  if (completing && t.repeat && REPEAT.test(t.repeat) && !nextId) {
    const base = t.dueAt ?? new Date();
    let due = addInterval(base, t.repeat);
    while (due.getTime() < Date.now()) due = addInterval(due, t.repeat);
    const reminderAt = t.reminderAt && t.dueAt ? new Date(due.getTime() - (t.dueAt.getTime() - t.reminderAt.getTime())) : null;
    const [n] = await db
      .insert(activities)
      .values({
        type: "task",
        subject: t.subject,
        body: t.body,
        bodyHtml: t.bodyHtml,
        contactId: t.contactId,
        dealId: t.dealId,
        ownerId: t.ownerId,
        taskType: t.taskType,
        priority: t.priority,
        queue: t.queue,
        repeat: t.repeat,
        dueAt: due,
        reminderAt,
        occurredAt: new Date(),
        metadata: { source: "repeat", previousTaskId: t.id },
      })
      .returning({ id: activities.id });
    nextId = n!.id;
  }
  await db
    .update(activities)
    .set({
      completedAt: completing ? new Date() : null,
      updatedAt: new Date(),
      metadata: nextId ? { ...meta, nextTaskId: nextId } : meta,
    })
    .where(eq(activities.id, t.id));
}

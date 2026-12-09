import type { TimelineItem } from "@/components/timeline";
import type { Activity } from "@/db/schema";

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

export function toTimelineItems(rows: { activity: Activity; ownerName: string | null }[]): TimelineItem[] {
  return rows.map(({ activity: a, ownerName }) => ({
    id: a.id,
    type: a.type,
    subject: a.subject,
    body: a.body,
    bodyHtml: a.bodyHtml,
    direction: a.direction,
    occurredAt: iso(a.occurredAt)!,
    dueAt: iso(a.dueAt),
    completedAt: iso(a.completedAt),
    reminderAt: iso(a.reminderAt),
    repeat: a.repeat,
    taskType: a.taskType,
    priority: a.priority,
    queue: a.queue,
    ownerId: a.ownerId,
    ownerName,
    contactId: a.contactId,
    dealId: a.dealId,
    metadata: a.metadata ?? null,
  }));
}

import { brand } from "@brand";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { appBaseUrl } from "@/lib/email-send";
import { fullName } from "@/lib/format";
import { accessToken, hasCalendarAccess } from "@/lib/gmail";

const { activities, contacts, deals, users } = schema;
const API = "https://www.googleapis.com/calendar/v3";
const CALENDAR = "primary";
/** Length of the calendar block for a task. */
const BLOCK_MINUTES = 30;

/** Saved in the task's metadata.gcal once it's on someone's Google Calendar. */
type GcalLink = { eventId: string; userId: string; calendarId: string };

type Task = typeof activities.$inferSelect;
type Owner = typeof users.$inferSelect;

const TYPE_LABEL: Record<string, string> = { call: "Call", email: "Email", todo: "Task" };

export const taskGcal = (t: Pick<Task, "metadata">): GcalLink | null => {
  const g = (t.metadata as Record<string, unknown> | null)?.gcal as GcalLink | undefined;
  return g?.eventId && g.userId ? g : null;
};

async function gfetch(owner: Owner, path: string, init: RequestInit) {
  const token = await accessToken(owner);
  return fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    cache: "no-store",
  });
}

async function googleError(res: Response) {
  if (res.status === 401 || res.status === 403) {
    return new Error("The CRM doesn't have permission to add to Google Calendar. Reconnect Google in Settings and allow Calendar.");
  }
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  return new Error(`Google Calendar error: ${json.error?.message ?? res.status}`);
}

/** Title, details and times of the 30-minute block for a task. */
async function eventFor(t: Task, owner: Owner) {
  const [contact] = t.contactId ? await db.select().from(contacts).where(eq(contacts.id, t.contactId)) : [];
  const [deal] = t.dealId ? await db.select({ id: deals.id, name: deals.name }).from(deals).where(eq(deals.id, t.dealId)) : [];
  const base = (await appBaseUrl()) ?? "";
  const name = contact ? fullName(contact) : null;
  const label = TYPE_LABEL[t.taskType ?? "todo"] ?? "Task";
  const done = t.completedAt ? "✓ " : "";
  const summary = `${done}${label}: ${t.subject ?? "Task"}${name && !(t.subject ?? "").includes(name) ? ` (${name})` : ""}`;

  const lines: string[] = [];
  if (t.body?.trim()) lines.push(t.body.trim(), "");
  if (contact) {
    lines.push(`Contact: ${name}`);
    if (contact.phone) lines.push(`Phone: ${contact.phone}`);
    if (contact.email) lines.push(`Email: ${contact.email}`);
    if (base) lines.push(`Open contact: ${base}/contacts/${contact.id}`);
    lines.push("");
  }
  if (deal) {
    lines.push(`Deal: ${deal.name}`);
    if (base) lines.push(`Open deal: ${base}/deals/${deal.id}`);
    lines.push("");
  }
  if (t.priority) lines.push(`Priority: ${t.priority}`);
  if (base) lines.push(`Tasks: ${base}/tasks`);

  const start = t.dueAt!;
  const end = new Date(start.getTime() + BLOCK_MINUTES * 60000);
  const timeZone = owner.timeZone || brand.timeZone;
  return {
    summary,
    description: lines.join("\n").trim(),
    start: { dateTime: start.toISOString(), timeZone },
    end: { dateTime: end.toISOString(), timeZone },
    reminders: { useDefault: true },
    extendedProperties: { private: { crmTaskId: t.id } },
  };
}

async function removeEvent(link: GcalLink) {
  const [owner] = await db.select().from(users).where(eq(users.id, link.userId));
  if (!owner?.gmailRefreshToken) return;
  const res = await gfetch(owner, `/calendars/${encodeURIComponent(link.calendarId)}/events/${encodeURIComponent(link.eventId)}?sendUpdates=none`, {
    method: "DELETE",
  });
  // Already deleted in Google Calendar is fine.
  if (!res.ok && res.status !== 404 && res.status !== 410) throw await googleError(res);
}

async function saveLink(t: Task, link: GcalLink | null) {
  const { gcal: _old, ...rest } = (t.metadata ?? {}) as Record<string, unknown>;
  await db
    .update(activities)
    .set({ metadata: link ? { ...rest, gcal: link } : rest })
    .where(eq(activities.id, t.id));
}

/**
 * Put a task on its assignee's Google Calendar as a 30-minute block at the due time (want = true),
 * keep that event up to date, or take it off (want = false, or the task has no due time).
 */
export async function syncTaskCalendar(taskId: string, want: boolean) {
  const [t] = await db.select().from(activities).where(eq(activities.id, taskId));
  if (!t || t.type !== "task") return;
  let link = taskGcal(t);

  if (!want || !t.dueAt) {
    if (link) {
      await removeEvent(link);
      await saveLink(t, null);
    }
    return;
  }

  const [owner] = t.ownerId ? await db.select().from(users).where(eq(users.id, t.ownerId)) : [];
  if (!owner) throw new Error("Assign the task to someone to add it to Google Calendar.");
  if (!hasCalendarAccess(owner)) {
    throw new Error(`${owner.name} hasn't connected Google Calendar yet. Connect Google in Settings, then save the task again.`);
  }

  // Reassigned: move it from the old person's calendar to the new one's.
  if (link && link.userId !== owner.id) {
    await removeEvent(link).catch(() => {});
    link = null;
  }

  const body = JSON.stringify(await eventFor(t, owner));
  if (link) {
    const res = await gfetch(owner, `/calendars/${encodeURIComponent(link.calendarId)}/events/${encodeURIComponent(link.eventId)}?sendUpdates=none`, {
      method: "PATCH",
      body: JSON.stringify({ ...JSON.parse(body), status: "confirmed" }),
    });
    if (res.ok) return;
    // Deleted in Google Calendar: add it again below.
    if (res.status !== 404 && res.status !== 410) throw await googleError(res);
  }
  const res = await gfetch(owner, `/calendars/${CALENDAR}/events?sendUpdates=none`, { method: "POST", body });
  if (!res.ok) throw await googleError(res);
  const ev = (await res.json()) as { id: string };
  await saveLink(t, { eventId: ev.id, userId: owner.id, calendarId: CALENDAR });
}

/** Take a deleted task's block off Google Calendar (best effort). */
export async function removeTaskEvent(t: Pick<Task, "metadata">) {
  const link = taskGcal(t);
  if (link) await removeEvent(link).catch(() => {});
}

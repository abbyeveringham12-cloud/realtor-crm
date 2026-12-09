"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { aiConfigured, type CallInsights, summarizeCall } from "@/lib/call-insights";
import { APP_TIME_ZONE } from "@/lib/format";
import { currentUser } from "@/lib/session";

const { activities } = schema;

function refresh(contactId: string | null, dealId: string | null) {
  if (contactId) revalidatePath(`/contacts/${contactId}`);
  if (dealId) revalidatePath(`/deals/${dealId}`);
  revalidatePath("/tasks");
}

/** "Summarize" / "Redo summary" button on a Quo call. */
export async function summarizeCallNow(activityId: string, dealId?: string | null): Promise<{ ok: boolean; error?: string }> {
  if (!(await currentUser())) return { ok: false, error: "Not signed in" };
  if (!aiConfigured()) return { ok: false, error: "Call summaries aren't switched on yet: ANTHROPIC_API_KEY needs to be added in Netlify." };
  try {
    const r = await summarizeCall(activityId);
    refresh(r.contactId, dealId ?? r.dealId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't summarize this call" };
  }
}

/** 9 AM CRM time on the next weekday. */
function nextWeekday9am(now = new Date()) {
  const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const day = new Date(`${ymd(now)}T12:00:00Z`);
  do day.setUTCDate(day.getUTCDate() + 1);
  while (day.getUTCDay() === 0 || day.getUTCDay() === 6);
  const date = day.toISOString().slice(0, 10);
  const off = new Intl.DateTimeFormat("en-US", { timeZone: APP_TIME_ZONE, timeZoneName: "longOffset" })
    .formatToParts(new Date(`${date}T16:00:00Z`))
    .find((p) => p.type === "timeZoneName")?.value.match(/GMT([+-]\d{2}):?(\d{2})?/);
  return new Date(`${date}T09:00:00${off ? `${off[1]}:${off[2] ?? "00"}` : "-07:00"}`);
}

export type CallItemKey = `p${number}` | `n${number}`;

/**
 * Make tasks from a call's "Things I promised to send" (p0, p1…) and "Next steps" (n0, n1…).
 * Each item becomes one task, due next weekday at 9 AM, on the call's contact (and the deal when on a deal page).
 * Items that already have a task are skipped, so "Add all" can be pressed safely.
 */
export async function createTasksFromCall(activityId: string, keys: CallItemKey[], dealId?: string | null): Promise<{ ok: boolean; created: number; error?: string }> {
  const user = await currentUser();
  if (!user) return { ok: false, created: 0, error: "Not signed in" };
  const [call] = await db.select().from(activities).where(and(eq(activities.id, activityId), eq(activities.type, "call")));
  if (!call) return { ok: false, created: 0, error: "Call not found" };
  const m = (call.metadata ?? {}) as { ai?: CallInsights; aiTasks?: Record<string, string> };
  if (!m.ai) return { ok: false, created: 0, error: "This call has no summary yet." };
  const existing = m.aiTasks ?? {};
  const due = nextWeekday9am();
  const callDate = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, month: "short", day: "numeric" }).format(call.occurredAt);
  const made: Record<string, string> = {};
  for (const key of keys) {
    if (existing[key]) continue;
    const i = Number(key.slice(1));
    const promised = key.startsWith("p");
    const step = promised ? null : m.ai.nextSteps[i];
    const text = promised ? m.ai.promised[i] : step?.text;
    if (!text) continue;
    const note = `From the call on ${callDate}.${step?.when ? ` Timing mentioned: ${step.when}.` : ""}${step?.owner === "them" ? " They said they'd do this; follow up if it doesn't happen." : ""}`;
    const [row] = await db
      .insert(activities)
      .values({
        type: "task",
        subject: step?.owner === "them" ? `Follow up: ${text}` : text,
        body: note,
        bodyHtml: `<p>${note.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`,
        dueAt: due,
        taskType: promised ? "email" : "todo",
        priority: promised ? "high" : "medium",
        ownerId: user.id,
        contactId: call.contactId,
        dealId: dealId ?? call.dealId,
        occurredAt: new Date(),
        metadata: { source: "call-summary", callId: call.id },
      })
      .returning({ id: activities.id });
    made[key] = row!.id;
  }
  if (Object.keys(made).length) {
    await db
      .update(activities)
      .set({ metadata: sql`coalesce(${activities.metadata}, '{}'::jsonb) || jsonb_build_object('aiTasks', coalesce(${activities.metadata}->'aiTasks', '{}'::jsonb) || ${JSON.stringify(made)}::jsonb)` })
      .where(eq(activities.id, call.id));
  }
  refresh(call.contactId, dealId ?? call.dealId);
  return { ok: true, created: Object.keys(made).length };
}

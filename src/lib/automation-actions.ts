"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { currentUser } from "@/lib/session";

const ruleSchema = z.object({
  id: z.uuid().nullable(),
  name: z.string().trim().max(200).nullable(),
  active: z.boolean(),
  stageId: z.uuid().nullable(),
  dealId: z.uuid().nullable(),
  action: z.enum(["task", "email", "sms"]),
  templateId: z.uuid().nullable(),
  subject: z.string().trim().max(300).nullable(),
  body: z.string().max(20000).nullable(),
  taskType: z.enum(["todo", "call", "email"]),
  priority: z.enum(["low", "medium", "high"]),
  dueDays: z.coerce.number().int("Use whole days.").min(0).max(365),
  dueTime: z.string().regex(/^\d{2}:\d{2}$/, "Pick a time."),
  calendar: z.enum(["busy"]).nullable(),
});
export type AutomationInput = z.input<typeof ruleSchema>;
type Result = { ok: true; id: string } | { ok: false; error: string };

/** Add or change an automation (Templates > Automations). Saving re-arms it: only later stage moves run it. */
export async function saveAutomation(input: AutomationInput): Promise<Result> {
  const user = await currentUser();
  if (!user) return { ok: false, error: "Not signed in" };
  const p = ruleSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the values." };
  const { id, ...v } = p.data;
  if (v.action === "task" && !v.subject) return { ok: false, error: "Give the task a title." };
  if (v.action === "email" && !v.templateId && (!v.subject || !v.body?.trim())) return { ok: false, error: "Pick an email template, or type a subject and message." };
  if (v.action === "sms" && !v.templateId && !v.body?.trim()) return { ok: false, error: "Pick a text template, or type a message." };
  const now = new Date();
  const values = {
    ...v,
    name: v.name || null,
    subject: v.subject || null,
    // Typed as plain text; task notes and emails are turned into paragraphs when they run.
    body: v.body?.trim() || null,
    templateId: v.action === "task" ? null : v.templateId,
    calendar: v.action === "task" ? v.calendar : null,
    armedAt: now,
    updatedAt: now,
  };
  let savedId = id;
  if (id) await db.update(schema.automations).set(values).where(eq(schema.automations.id, id));
  else savedId = (await db.insert(schema.automations).values({ ...values, createdBy: user.id }).returning({ id: schema.automations.id }))[0]!.id;
  revalidatePath("/templates/automations");
  return { ok: true, id: savedId! };
}

export async function deleteAutomation(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await currentUser())) return { ok: false, error: "Not signed in" };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Not found" };
  await db.delete(schema.automations).where(eq(schema.automations.id, id));
  revalidatePath("/templates/automations");
  return { ok: true };
}

/** Turn an automation on or off from its card. Turning it on only affects later moves. */
export async function setAutomationActive(id: string, active: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await currentUser())) return { ok: false, error: "Not signed in" };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Not found" };
  const now = new Date();
  await db.update(schema.automations).set({ active, updatedAt: now, ...(active ? { armedAt: now } : {}) }).where(eq(schema.automations.id, id));
  revalidatePath("/templates/automations");
  return { ok: true };
}

"use server";

import { brand } from "@brand";
import { and, arrayOverlaps, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { linkActivitiesByPhone } from "@/lib/contact-links";
import { fetchGmailSignature, sendGmail } from "@/lib/gmail";
import { appBaseUrl, type ComposePayload, MAX_ATTACH_BYTES, EMAIL_RE, runCompose, sendTemplateEmailAs } from "@/lib/email-send";
import { fullName } from "@/lib/format";
import { isContactGroup, TYPED_PREFIX, type ContactGroup, type TemplateRecipients } from "@/lib/groups";
import { cleanEmailHtml, cleanHtml, htmlToText } from "@/lib/html";
import { fillMergeFields, type MergeValues } from "@/lib/merge-fields";
import { pickDefaultInbox } from "@/lib/quo-defaults";
import { normalizePhone } from "@/lib/phone";
import { upsertQuoMessage } from "@/lib/quo";
import { syncContactCalls } from "@/lib/quo-calls";
import { summarizePendingCalls } from "@/lib/call-insights";
import { syncContactGmail } from "@/lib/gmail-sync";
import { listQuoInboxes, type QuoInbox, sendQuoText } from "@/lib/quo-api";
import { currentUser, isAdmin } from "@/lib/session";
import { isAdminEmail } from "@/auth.config";
import { type BookingSettings, bookingLinksOf, parseBlockedEmails, slugify, WEEKDAYS } from "@/lib/booking-settings";
import { bookingSlugTaken } from "@/lib/booking";
import { addWelcomeTaskIfWon } from "@/lib/won-task";
import { dealTypeForPipeline, pipelineKey } from "@/lib/pipelines";
import { REPEAT, setTaskDone } from "@/lib/task-repeat";
import { removeTaskEvent, syncTaskCalendar, taskGcal } from "@/lib/task-calendar";
import { runAutomationsForDeal } from "@/lib/automations";

const { deals, contacts, activities, stageHistory } = schema;

const blankToNull = (v: FormDataEntryValue | null) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s === "" ? null : s;
};

async function requireUser() {
  const user = await currentUser();
  if (!user) throw new Error("Not signed in");
  return user;
}

/** Move a deal to a stage (and position) — called when a tile is dropped on the board. */
export async function moveDeal(dealId: string, stageId: string, sortOrder: number) {
  const user = await requireUser();
  let moved = false;
  await db.transaction(async (tx) => {
    const [deal] = await tx.select().from(deals).where(eq(deals.id, dealId));
    if (!deal) throw new Error("Deal not found");
    const now = new Date();
    if (deal.stageId !== stageId) {
      moved = true;
      await tx
        .update(stageHistory)
        .set({ exitedAt: now })
        .where(and(eq(stageHistory.dealId, dealId), isNull(stageHistory.exitedAt)));
      await tx.insert(stageHistory).values({ dealId, stageId, enteredAt: now });
      const [to] = await tx.select({ pipeline: schema.stages.pipeline }).from(schema.stages).where(eq(schema.stages.id, stageId));
      await tx
        .update(deals)
        .set({ stageId, sortOrder, stageEnteredAt: now, updatedAt: now, dealType: dealTypeForPipeline(to?.pipeline) ?? deal.dealType })
        .where(eq(deals.id, dealId));
      await addWelcomeTaskIfWon(tx, deal, stageId, user.id);
    } else {
      await tx.update(deals).set({ sortOrder, updatedAt: now }).where(eq(deals.id, dealId));
    }
  });
  // Templates > Automations for the new stage (the cron catches anything this misses).
  if (moved) await runAutomationsForDeal(dealId, stageId, user.id).catch((e) => console.error("[automations]", e));
  revalidatePath("/deals");
  revalidatePath(`/deals/${dealId}`);
  revalidatePath("/tasks");
}

const money = z.string().regex(/^\d+(\.\d+)?$/, "Enter a number, like 450000.").nullable();
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const dealSchema = z.object({
  name: z.string().min(1, "Deal name is required"),
  stageId: z.uuid(),
  contactId: z.uuid().nullable(),
  ownerId: z.uuid().nullable(),
  price: money,
  commission: money,
  closeDate: ymd,
  earnestMoneyDue: ymd,
  mutualAcceptance: ymd,
  dueDiligence: ymd,
  finalWalkthrough: ymd,
  possession: ymd,
  agentSplit: z.string().nullable(),
  teamSplit: z.string().nullable(),
  address: z.string().nullable(),
  description: z.string().nullable(),
});

const moneyIn = (v: FormDataEntryValue | null) => {
  const s = blankToNull(v);
  return s ? s.replace(/[$,\s]/g, "") : null;
};
const at = (v: string | null) => (v ? new Date(`${v}T12:00:00`) : null);

/** Deal form fields → database columns. Commission is stored as the deal's revenue (both ends of the range). */
async function parseDeal(form: FormData) {
  const d = dealSchema.parse({
    name: blankToNull(form.get("name")) ?? blankToNull(form.get("address")) ?? "",
    stageId: form.get("stageId"),
    contactId: blankToNull(form.get("contactId")),
    ownerId: blankToNull(form.get("ownerId")),
    price: moneyIn(form.get("price")),
    commission: moneyIn(form.get("commission")),
    closeDate: blankToNull(form.get("closeDate")),
    earnestMoneyDue: blankToNull(form.get("earnestMoneyDue")),
    mutualAcceptance: blankToNull(form.get("mutualAcceptance")),
    dueDiligence: blankToNull(form.get("dueDiligence")),
    finalWalkthrough: blankToNull(form.get("finalWalkthrough")),
    possession: blankToNull(form.get("possession")),
    agentSplit: blankToNull(form.get("agentSplit")),
    teamSplit: blankToNull(form.get("teamSplit")),
    address: blankToNull(form.get("address")),
    description: blankToNull(form.get("description")),
  });
  const [stage] = await db.select({ pipeline: schema.stages.pipeline }).from(schema.stages).where(eq(schema.stages.id, d.stageId));
  return {
    name: d.name,
    stageId: d.stageId,
    contactId: d.contactId,
    ownerId: d.ownerId,
    price: d.price,
    revenueMin: d.commission,
    revenueMax: d.commission,
    closeDate: at(d.closeDate),
    earnestMoneyDue: at(d.earnestMoneyDue),
    mutualAcceptance: at(d.mutualAcceptance),
    dueDiligence: at(d.dueDiligence),
    finalWalkthrough: at(d.finalWalkthrough),
    possession: at(d.possession),
    agentSplit: d.agentSplit,
    teamSplit: d.teamSplit,
    address: d.address,
    description: d.description,
    dealType: dealTypeForPipeline(stage?.pipeline),
  };
}

export async function createDeal(form: FormData) {
  const user = await requireUser();
  const data = await parseDeal(form);
  const now = new Date();
  const [deal] = await db
    .insert(deals)
    .values({
      ...data,
      ownerId: data.ownerId ?? user.id,
      stageEnteredAt: now,
      sortOrder: -now.getTime() / 1000, // newest on top
    })
    .returning();
  await db.insert(stageHistory).values({ dealId: deal!.id, stageId: deal!.stageId, enteredAt: now });
  await addWelcomeTaskIfWon(db, deal!, deal!.stageId, user.id);
  await runAutomationsForDeal(deal!.id, deal!.stageId, user.id).catch((e) => console.error("[automations]", e));
  revalidatePath("/deals");
  revalidatePath("/tasks");
  redirect(`/deals/${deal!.id}`);
}

export async function updateDeal(dealId: string, form: FormData) {
  await requireUser();
  const data = await parseDeal(form);
  const [existing] = await db.select().from(deals).where(eq(deals.id, dealId));
  if (!existing) throw new Error("Deal not found");
  if (existing.stageId !== data.stageId) {
    await moveDeal(dealId, data.stageId, existing.sortOrder);
  }
  await db
    .update(deals)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(deals.id, dealId));
  revalidatePath(`/deals/${dealId}`);
  revalidatePath("/deals");
}

export async function deleteDeal(dealId: string) {
  await requireUser();
  await db.delete(deals).where(eq(deals.id, dealId));
  revalidatePath("/deals");
  redirect("/deals");
}

const contactFields = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "lifecycleStage",
  "leadStatus",
  "leadSource",
  "source",
  "address",
  "city",
  "message",
  "propertyType",
  "rentalInterest",
  "currentlyRenting",
  "bedrooms",
] as const;

function parseContact(form: FormData) {
  const out: Record<string, string | null> = {};
  for (const f of contactFields) out[f] = blankToNull(form.get(f));
  if (out.email) out.email = out.email.toLowerCase();
  if (!out.firstName && !out.lastName && !out.email && !out.phone) {
    throw new Error("Add at least a name, email or phone");
  }
  return out as { [K in (typeof contactFields)[number]]: string | null };
}

export async function createContact(form: FormData) {
  const user = await requireUser();
  const data = parseContact(form);
  const phoneNormalized = normalizePhone(data.phone);
  const [c] = await db
    .insert(contacts)
    .values({ ...data, phoneNormalized, ownerId: user.id, source: data.source ?? "Manual" })
    .returning();
  await linkActivitiesByPhone(db, c!.id, phoneNormalized);
  revalidatePath("/contacts");
  redirect(`/contacts/${c!.id}`);
}

export async function updateContact(contactId: string, form: FormData) {
  await requireUser();
  const data = parseContact(form);
  const phoneNormalized = normalizePhone(data.phone);
  await db.update(contacts).set({ ...data, phoneNormalized, updatedAt: new Date() }).where(eq(contacts.id, contactId));
  await linkActivitiesByPhone(db, contactId, phoneNormalized);
  revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/contacts");
}

const INLINE_FIELDS = ["leadStatus", "leadSource"] as const;
const INLINE_TEXT_FIELDS = ["firstName", "lastName", "email", "phone", "address", "city", "message"] as const;
export type InlineTextField = (typeof INLINE_TEXT_FIELDS)[number];

/** Quick edit of a text cell in the contacts table. Saves on Enter or when the cell loses focus. */
export async function setContactText(contactId: string, field: InlineTextField, raw: string): Promise<{ ok: true; value: string | null } | { ok: false; error: string }> {
  await requireUser();
  if (!INLINE_TEXT_FIELDS.includes(field)) return { ok: false, error: "That field can't be edited here." };
  let value: string | null = raw.trim().slice(0, field === "message" ? 4000 : 200) || null;
  const patch: Record<string, string | null | Date> = { updatedAt: new Date() };
  if (field === "email" && value) {
    value = value.toLowerCase();
    if (!z.email().safeParse(value).success) return { ok: false, error: "That doesn't look like an email address." };
  }
  patch[field] = value;
  let phoneNormalized: string | null = null;
  if (field === "phone") {
    phoneNormalized = normalizePhone(value);
    patch.phoneNormalized = phoneNormalized;
  }
  await db.transaction(async (tx) => {
    await tx.update(contacts).set(patch).where(eq(contacts.id, contactId));
    if (phoneNormalized) await linkActivitiesByPhone(tx, contactId, phoneNormalized);
  });
  revalidatePath("/contacts");
  revalidatePath(`/contacts/${contactId}`);
  return { ok: true, value };
}

/** Inline edit from the contacts table (Lead status / Lead source dropdowns). */
export async function setContactField(contactId: string, field: (typeof INLINE_FIELDS)[number], value: string | null) {
  await requireUser();
  if (!INLINE_FIELDS.includes(field)) throw new Error("Field can't be edited here");
  await db
    .update(contacts)
    .set({ [field]: value || null, updatedAt: new Date() })
    .where(eq(contacts.id, contactId));
  revalidatePath("/contacts");
  revalidatePath(`/contacts/${contactId}`);
}

/** Set a contact's groups. Saved as soon as a group is ticked or unticked. */
export async function setContactGroups(contactId: string, groups: string[]) {
  await requireUser();
  const clean = [...new Set(groups.filter(isContactGroup))];
  await db.update(contacts).set({ groups: clean, updatedAt: new Date() }).where(eq(contacts.id, contactId));
  revalidatePath("/contacts");
  revalidatePath(`/contacts/${contactId}`);
}

export async function deleteContact(contactId: string) {
  await requireUser();
  await db.delete(contacts).where(eq(contacts.id, contactId));
  revalidatePath("/contacts");
  redirect("/contacts");
}

const activitySchema = z.object({
  type: z.enum(["note", "task", "call", "email", "meeting"]),
  subject: z.string().nullable(),
  body: z.string().nullable(),
  bodyHtml: z.string().nullable(),
  dueAt: z.string().nullable(),
  occurredAt: z.string().nullable(),
  direction: z.string().nullable(),
  outcome: z.string().nullable(),
  contactId: z.uuid().nullable(),
  dealId: z.uuid().nullable(),
});

/** Log a note, call, email or meeting (or a quick task) against a contact and/or deal. */
export async function addActivity(form: FormData) {
  const user = await requireUser();
  const a = activitySchema.parse({
    type: form.get("type"),
    subject: blankToNull(form.get("subject")),
    body: blankToNull(form.get("body")),
    bodyHtml: blankToNull(form.get("bodyHtml")),
    dueAt: blankToNull(form.get("dueAt")),
    occurredAt: blankToNull(form.get("occurredAt")),
    direction: blankToNull(form.get("direction")),
    outcome: blankToNull(form.get("outcome")),
    contactId: blankToNull(form.get("contactId")),
    dealId: blankToNull(form.get("dealId")),
  });
  const bodyHtml = cleanHtml(a.bodyHtml);
  const body = bodyHtml ? htmlToText(bodyHtml) : a.body;
  if (!a.subject && !body) throw new Error("Write something first");
  await db.insert(activities).values({
    type: a.type,
    subject: a.subject,
    body,
    bodyHtml,
    direction: a.direction,
    contactId: a.contactId,
    dealId: a.dealId,
    ownerId: user.id,
    occurredAt: a.occurredAt ? new Date(a.occurredAt) : new Date(),
    dueAt: a.type === "task" && a.dueAt ? new Date(a.dueAt) : null,
    taskType: a.type === "task" ? "todo" : null,
    metadata: a.outcome ? { outcome: a.outcome, source: "manual" } : { source: "manual" },
  });
  revalidateRecord(a.contactId, a.dealId);
}


const taskSchema = z.object({
  id: z.uuid().nullable(),
  subject: z.string().min(1, "Give the task a title"),
  bodyHtml: z.string().nullable(),
  dueAt: z.iso.datetime({ offset: true }).nullable(),
  reminderAt: z.iso.datetime({ offset: true }).nullable(),
  repeat: z.string().regex(REPEAT).nullable(),
  taskType: z.enum(["todo", "call", "email"]),
  priority: z.enum(["low", "medium", "high"]).nullable(),
  queue: z.string().max(80).nullable(),
  ownerId: z.uuid().nullable(),
  contactId: z.uuid().nullable(),
  dealId: z.uuid().nullable(),
});

/**
 * Create or edit a task from the HubSpot-style task panel. Returns the task id, and a warning when the task
 * was saved but couldn't be put on Google Calendar.
 */
export async function saveTask(form: FormData): Promise<{ id: string; calendarError?: string }> {
  const user = await requireUser();
  const t = taskSchema.parse({
    id: blankToNull(form.get("id")),
    subject: blankToNull(form.get("subject")) ?? "",
    bodyHtml: blankToNull(form.get("bodyHtml")),
    dueAt: blankToNull(form.get("dueAt")),
    reminderAt: blankToNull(form.get("reminderAt")),
    repeat: blankToNull(form.get("repeat")),
    taskType: blankToNull(form.get("taskType")) ?? "todo",
    priority: blankToNull(form.get("priority")),
    queue: blankToNull(form.get("queue")),
    ownerId: blankToNull(form.get("ownerId")),
    contactId: blankToNull(form.get("contactId")),
    dealId: blankToNull(form.get("dealId")),
  });
  const bodyHtml = cleanHtml(t.bodyHtml);
  const values = {
    subject: t.subject,
    body: bodyHtml ? htmlToText(bodyHtml) : null,
    bodyHtml,
    dueAt: t.dueAt ? new Date(t.dueAt) : null,
    reminderAt: t.reminderAt ? new Date(t.reminderAt) : null,
    repeat: t.repeat,
    taskType: t.taskType,
    priority: t.priority,
    queue: t.queue,
    ownerId: t.ownerId ?? user.id,
    contactId: t.contactId,
    dealId: t.dealId,
    updatedAt: new Date(),
  };
  let id = t.id;
  if (id) {
    const [old] = await db.select().from(activities).where(and(eq(activities.id, id), eq(activities.type, "task")));
    if (!old) throw new Error("Task not found");
    const reminderMoved = (old.reminderAt?.getTime() ?? null) !== (values.reminderAt?.getTime() ?? null);
    // A new due time gets its own "due now" email (see api/cron/reminders).
    const dueMoved = (old.dueAt?.getTime() ?? null) !== (values.dueAt?.getTime() ?? null);
    const { dueEmailSentAt: _sent, ...restMeta } = (old.metadata ?? {}) as Record<string, unknown>;
    await db
      .update(activities)
      .set({ ...values, ...(reminderMoved ? { reminderSentAt: null } : {}), ...(dueMoved ? { metadata: restMeta } : {}) })
      .where(eq(activities.id, id));
    revalidateRecord(old.contactId, old.dealId);
  } else {
    const [row] = await db
      .insert(activities)
      .values({ ...values, type: "task", occurredAt: new Date(), metadata: { source: "manual" } })
      .returning({ id: activities.id });
    id = row!.id;
  }
  let calendarError: string | undefined;
  try {
    await syncTaskCalendar(id, form.get("gcal") === "on");
  } catch (e) {
    calendarError = e instanceof Error ? e.message : "Couldn't update Google Calendar";
  }
  revalidateRecord(t.contactId, t.dealId);
  revalidatePath("/tasks");
  return { id, calendarError };
}

export async function toggleTask(activityId: string) {
  await requireUser();
  const [t] = await db.select().from(activities).where(eq(activities.id, activityId));
  if (!t) return;
  await setTaskDone(t, !t.completedAt);
  if (taskGcal(t)) {
    // Mark the calendar block done (or not), and put the next repeat on the calendar too.
    await syncTaskCalendar(t.id, true).catch(() => {});
    const [after] = await db.select({ metadata: activities.metadata }).from(activities).where(eq(activities.id, t.id));
    const nextId = (after?.metadata as Record<string, unknown> | null)?.nextTaskId;
    const hadNext = !!(t.metadata as Record<string, unknown> | null)?.nextTaskId;
    if (typeof nextId === "string" && !hadNext) await syncTaskCalendar(nextId, true).catch(() => {});
  }
  revalidateRecord(t.contactId, t.dealId);
  revalidatePath("/tasks");
}

export async function deleteActivity(activityId: string) {
  await requireUser();
  const [t] = await db.delete(activities).where(eq(activities.id, activityId)).returning();
  if (t) {
    await removeTaskEvent(t);
    revalidateRecord(t.contactId, t.dealId);
  }
  revalidatePath("/tasks");
}

function emailList(v: FormDataEntryValue | null, label: string) {
  const list = (typeof v === "string" ? v : "")
    .split(/[,;\s]+/)
    .map((e) => e.trim())
    .filter(Boolean);
  const bad = list.find((e) => !EMAIL_RE.test(e));
  if (bad) throw new Error(`"${bad}" in ${label} isn't a valid email address`);
  return list;
}

/** Send an email through the signed-in user's Gmail and log it on the record. */
/** Read the composer's form into a ComposePayload (validated, attachments as base64). */
async function composePayload(form: FormData): Promise<ComposePayload> {
  const to = emailList(form.get("to"), "To");
  const cc = emailList(form.get("cc"), "Cc");
  const bcc = emailList(form.get("bcc"), "Bcc");
  if (!to.length) throw new Error("Add at least one recipient.");
  const subject = blankToNull(form.get("subject"));
  if (!subject) throw new Error("Add a subject.");
  const bodyHtml = cleanEmailHtml(blankToNull(form.get("bodyHtml"))) ?? "";
  const files = form.getAll("attachments").filter((f): f is File => f instanceof File && f.size > 0);
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > MAX_ATTACH_BYTES) throw new Error("Attachments can be up to 4 MB in total.");
  const attachments = await Promise.all(
    files.map(async (f) => ({ filename: f.name, contentType: f.type, b64: Buffer.from(await f.arrayBuffer()).toString("base64") })),
  );
  let confidential: ComposePayload["confidential"] = null;
  const days = Number(form.get("confidentialDays"));
  if (form.get("confidential") === "on" && days > 0) {
    let passcodePhone: string | null = null;
    if (form.get("confidentialPasscode") === "on") {
      passcodePhone = normalizePhone(blankToNull(form.get("confidentialPhone")));
      if (!passcodePhone || passcodePhone.replace(/\D/g, "").length < 10) throw new Error("Add the recipient's mobile number for the SMS passcode.");
    }
    confidential = { expiresAt: new Date(Date.now() + Math.min(days, 1830) * 86400_000).toISOString(), passcodePhone };
  }
  const threadId = blankToNull(form.get("threadId"));
  let contactId = blankToNull(form.get("contactId"));
  // Sent from the Inbox with no contact picked: log it on the contact it's addressed to, if there is one.
  if (!contactId && form.get("autoContact") === "on") {
    const [match] = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(inArray(sql`lower(${contacts.email})`, [...to, ...cc].map((e) => e.toLowerCase())))
      .limit(1);
    contactId = match?.id ?? null;
  }
  return {
    thread: threadId && /^[A-Za-z0-9]+$/.test(threadId) ? { threadId, inReplyTo: blankToNull(form.get("inReplyTo")) } : null,
    quoteHtml: cleanEmailHtml(blankToNull(form.get("quoteHtml"))),
    draftId: /^[A-Za-z0-9_-]+$/.test(String(form.get("draftId") ?? "")) ? String(form.get("draftId")) : null,
    to,
    cc,
    bcc,
    subject,
    bodyHtml,
    includeSignature: form.get("includeSignature") === "on",
    track: form.get("track") === "on",
    attachments,
    contactId,
    dealId: blankToNull(form.get("dealId")),
    followUp: form.get("followUp") === "on" ? { type: blankToNull(form.get("followUpType")) ?? "todo", dueAt: blankToNull(form.get("followUpDueAt")) } : null,
    completeTaskId: blankToNull(form.get("completeTaskId")),
    confidential,
  };
}

/** Send an email through the signed-in user's Gmail and log it on the record, or schedule it (sendAt). */
export async function sendEmail(form: FormData): Promise<{ ok: true; scheduledFor?: string } | { ok: false; error: string }> {
  try {
    const user = await requireUser();
    if (!user.gmailRefreshToken) return { ok: false, error: "Connect Gmail in Settings before sending." };
    const p = await composePayload(form);
    const sendAt = blankToNull(form.get("sendAt"));
    if (sendAt) {
      const when = new Date(sendAt);
      if (Number.isNaN(when.getTime())) return { ok: false, error: "Pick a valid date and time." };
      if (when.getTime() < Date.now() - 60_000) return { ok: false, error: "Pick a time in the future." };
      // Confidential expiry counts from when it actually goes out.
      if (p.confidential) p.confidential.expiresAt = new Date(new Date(p.confidential.expiresAt).getTime() + Math.max(0, when.getTime() - Date.now())).toISOString();
      await db.insert(schema.scheduledEmails).values({
        ownerId: user.id,
        kind: "compose",
        sendAt: when,
        subject: p.subject,
        toList: p.to.join(", "),
        payload: p as unknown as Record<string, unknown>,
        contactId: p.contactId,
        dealId: p.dealId,
      });
      revalidateRecord(p.contactId, p.dealId);
      return { ok: true, scheduledFor: when.toISOString() };
    }
    await runCompose(user, p);
    if (p.followUp || p.completeTaskId) revalidatePath("/tasks");
    revalidateRecord(p.contactId, p.dealId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't send the email" };
  }
}

export async function saveEmailSignature(form: FormData) {
  const user = await requireUser();
  await db
    .update(schema.users)
    .set({ emailSignature: cleanEmailHtml(blankToNull(form.get("signature"))), updatedAt: new Date() })
    .where(eq(schema.users.id, user.id));
  revalidatePath("/settings");
}

/** Copy the signature set in Gmail (Settings > General > Signature) into the CRM. */
export async function importGmailSignature(): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const user = await requireUser();
    const sig = await fetchGmailSignature(user);
    if (!sig) return { ok: false, error: "Gmail doesn't have a signature set for this address." };
    await db
      .update(schema.users)
      .set({ emailSignature: cleanEmailHtml(sig), updatedAt: new Date() })
      .where(eq(schema.users.id, user.id));
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't read the Gmail signature" };
  }
}

export async function disconnectGmail() {
  const user = await requireUser();
  await db.update(schema.users).set({ gmailRefreshToken: null, googleScopes: null, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  revalidatePath("/settings");
}

/** Save the booking page settings from the Settings page. */
export async function saveBookingSettings(form: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const num = (k: string, min: number, max: number, fallback: number) => {
    const n = Number(form.get(k));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  const links = bookingLinksOf(user);
  const index = Math.max(0, Math.min(links.length - 1, Number(form.get("link")) || 0));
  const current = links[index]!;
  const slug = slugify(String(form.get("slug") ?? ""));
  if (!slug) return { ok: false, error: "Give the page a link name, like intro." };
  if (await bookingSlugTaken(slug, { userId: user.id, index })) return { ok: false, error: "That link name is already used. Pick another one." };
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  const hours = WEEKDAYS.map((_, i) => {
    if (form.get(`day${i}`) !== "on") return [];
    const start = String(form.get(`start${i}`) ?? "");
    const end = String(form.get(`end${i}`) ?? "");
    return hhmm.test(start) && hhmm.test(end) && start < end ? [{ start, end }] : [];
  });
  const timeZone = String(form.get("timeZone") ?? current.timeZone);
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch {
    return { ok: false, error: "Unknown time zone." };
  }
  // The photo is kept on the first link and shared by the others.
  const photoIn = index === 0 ? String(form.get("photoData") ?? "") : "";
  let photoData = current.photoData ?? null;
  if (photoIn === "remove") photoData = null;
  else if (photoIn) {
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photoIn) || photoIn.length > 400_000) {
      return { ok: false, error: "That photo couldn't be used. Try a JPG or PNG." };
    }
    photoData = photoIn;
  }
  const next: BookingSettings = {
    ...current,
    photoData,
    enabled: form.get("enabled") === "on",
    slug,
    title: String(form.get("title") ?? "").trim().slice(0, 200) || current.title,
    description: String(form.get("description") ?? "").trim().slice(0, 1000),
    durationMin: num("durationMin", 10, 240, current.durationMin),
    incrementMin: num("incrementMin", 5, 120, current.incrementMin),
    bufferMin: num("bufferMin", 0, 120, current.bufferMin),
    noticeHours: num("noticeHours", 0, 24 * 14, current.noticeHours),
    horizonDays: num("horizonDays", 1, 180, current.horizonDays),
    timeZone,
    hours,
    reminders: [...new Set(
      [0, 1, 2]
        .map((i) => {
          const n = Number(form.get(`reminder${i}`));
          const unit = Number(form.get(`reminderUnit${i}`)) || 60;
          return Number.isFinite(n) && n > 0 ? Math.round(n * unit) : 0;
        })
        .filter((m) => m > 0 && m <= 14 * 1440),
    )].sort((a, b) => b - a),
  };
  // One blocked list for all of this person's links.
  const blockedEmails = form.has("blockedEmails") ? parseBlockedEmails(String(form.get("blockedEmails") ?? "")) : (current.blockedEmails ?? []);
  await saveBookingLinks(user.id, links.map((l, i) => ({ ...(i === index ? next : l), blockedEmails })));
  revalidatePath("/settings");
  return { ok: true };
}

/** Store the first link on users.booking and the rest on users.booking_links (extra links don't keep their own photo). */
async function saveBookingLinks(userId: string, links: BookingSettings[]) {
  const [first, ...extra] = links;
  await db
    .update(schema.users)
    .set({ booking: first, bookingLinks: extra.map((l) => ({ ...l, photoData: null, photoUrl: null })), updatedAt: new Date() })
    .where(eq(schema.users.id, userId));
}

/** Add another booking link (a copy of the first one, turned off) and return its position. */
export async function addBookingLink(): Promise<{ ok: true; index: number } | { ok: false; error: string }> {
  const user = await requireUser();
  const links = bookingLinksOf(user);
  if (links.length >= 10) return { ok: false, error: "You can have up to 10 booking links." };
  const base = links[0]!;
  let n = links.length + 1;
  let slug = `${base.slug}-${n}`;
  while (await bookingSlugTaken(slug, { userId: user.id, index: -1 })) slug = `${base.slug}-${++n}`;
  await saveBookingLinks(user.id, [...links, { ...base, enabled: false, slug, title: `${base.title} (${n})` }]);
  revalidatePath("/settings");
  return { ok: true, index: links.length };
}

/** Pause or resume one booking link. A paused page stays up but nobody can book. */
export async function setBookingPaused(index: number, paused: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const links = bookingLinksOf(user);
  if (!Number.isInteger(index) || index < 0 || index >= links.length) return { ok: false, error: "That booking link wasn't found." };
  await saveBookingLinks(user.id, links.map((l, i) => (i === index ? { ...l, paused } : l)));
  revalidatePath("/settings");
  return { ok: true };
}

/** Delete one of the extra booking links (the first one can only be turned off). */
export async function deleteBookingLink(index: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const links = bookingLinksOf(user);
  if (!Number.isInteger(index) || index < 1 || index >= links.length) return { ok: false, error: "The first link can't be deleted. Turn it off instead." };
  await saveBookingLinks(user.id, links.filter((_, i) => i !== index));
  revalidatePath("/settings");
  return { ok: true };
}

function revalidateRecord(contactId: string | null, dealId: string | null) {
  if (contactId) revalidatePath(`/contacts/${contactId}`);
  if (dealId) revalidatePath(`/deals/${dealId}`);
  revalidatePath("/deals");
}

const templateSchema = z.object({
  id: z.uuid().nullable(),
  kind: z.enum(["email", "sms"]),
  name: z.string().min(1, "Give the template a name").max(120),
  subject: z.string().max(300).nullable(),
  body: z.string().max(100_000),
  recipients: z
    .object({
      contactIds: z.array(z.uuid()).max(2000),
      groups: z.array(z.string()).max(10),
      stages: z.array(z.uuid()).max(50).optional(),
      emails: z.array(z.email("A To address doesn't look right")).max(200).optional(),
    })
    .nullable(),
  cc: z.array(z.email("A Cc address doesn't look right")).max(10),
});

/** Create or update an email or text template. Returns its id. */
export async function saveTemplate(form: FormData) {
  const user = await requireUser();
  const t = templateSchema.parse({
    id: blankToNull(form.get("id")),
    kind: form.get("kind"),
    name: blankToNull(form.get("name")) ?? "",
    subject: blankToNull(form.get("subject")),
    body: (form.get("body") as string | null) ?? "",
    recipients: parseRecipients(form.get("recipients")),
    cc: String(form.get("cc") ?? "").split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean),
  });
  const body = t.kind === "email" ? (cleanEmailHtml(t.body) ?? "") : t.body.trim();
  if (!body && !t.subject) throw new Error("Write the message first");
  const recipients: TemplateRecipients | null =
    t.recipients && (t.recipients.contactIds.length || t.recipients.groups.length || t.recipients.stages?.length || t.recipients.emails?.length)
      ? {
          contactIds: [...new Set(t.recipients.contactIds)],
          groups: t.recipients.groups.filter(isContactGroup),
          stages: [...new Set(t.recipients.stages ?? [])],
          emails: t.kind === "email" ? [...new Set((t.recipients.emails ?? []).map((e) => e.trim().toLowerCase()))] : [],
        }
      : null;
  const values = { kind: t.kind, name: t.name, subject: t.kind === "email" ? t.subject : null, body, recipients, cc: t.kind === "email" ? [...new Set(t.cc)] : [], updatedAt: new Date() };
  let id = t.id;
  if (id) {
    await db.update(schema.templates).set(values).where(eq(schema.templates.id, id));
  } else {
    const [row] = await db.insert(schema.templates).values({ ...values, ownerId: user.id }).returning({ id: schema.templates.id });
    id = row!.id;
  }
  revalidatePath(`/templates/${t.kind}`);
  return id;
}

export async function deleteTemplate(id: string) {
  await requireUser();
  const [t] = await db.delete(schema.templates).where(eq(schema.templates.id, id)).returning();
  if (t) revalidatePath(`/templates/${t.kind}`);
}

/** Quo inboxes the user can text from (for the composer's From list). */
export async function getTextInboxes(): Promise<{ ok: true; inboxes: QuoInbox[]; mine: string | null } | { ok: false; error: string }> {
  try {
    const user = await requireUser();
    return { ok: true, inboxes: await listQuoInboxes(), mine: user.quoPhoneNumberId ?? null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load your Quo numbers" };
  }
}

/** Send a text through Quo and log it on the record right away (the Quo webhook later updates its status). */
export async function sendText(form: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const user = await requireUser();
    const to = normalizePhone(blankToNull(form.get("to")));
    if (!to || to.replace(/\D/g, "").length < 10) return { ok: false, error: "Add a valid phone number to text." };
    const from = blankToNull(form.get("from"));
    if (!from) return { ok: false, error: "Pick the Quo number to text from." };
    const content = (blankToNull(form.get("body")) ?? "").slice(0, 1600);
    if (!content) return { ok: false, error: "Write a message first." };
    const contactId = blankToNull(form.get("contactId"));
    const dealId = blankToNull(form.get("dealId"));

    const sent = await sendQuoText({ from, to, content });
    await upsertQuoMessage(db, sent);
    // Attach it to this record and sender even if the number isn't on the contact yet.
    await db
      .update(activities)
      .set({
        ownerId: user.id,
        ...(contactId ? { contactId } : {}),
        ...(dealId ? { dealId } : {}),
        updatedAt: new Date(),
      })
      .where(eq(activities.externalId, `quo:sms:${sent.id}`));
    revalidateRecord(contactId, dealId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't send the text" };
  }
}

function parseRecipients(v: FormDataEntryValue | null): TemplateRecipients | null {
  if (typeof v !== "string" || !v) return null;
  try {
    const r = JSON.parse(v) as Partial<TemplateRecipients>;
    return {
      contactIds: Array.isArray(r.contactIds) ? r.contactIds : [],
      groups: Array.isArray(r.groups) ? r.groups.filter(isContactGroup) : [],
      stages: Array.isArray(r.stages) ? r.stages : [],
      emails: Array.isArray(r.emails) ? r.emails.filter((e): e is string => typeof e === "string") : [],
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Sending a template to many contacts from the Templates page.
// The browser asks for the recipient list, then sends one request per contact,
// so a big group never hits the server's time limit and progress can be shown.
// ---------------------------------------------------------------------------

export type RecipientOption = { id: string; name: string; email: string | null; phone: string | null; groups: string[] };

/** Live search for the template recipient box (empty query lists contacts A to Z). */
export async function searchRecipientContacts(q: string): Promise<RecipientOption[]> {
  await requireUser();
  const term = q.trim();
  const like = `%${term}%`;
  const digits = term.replace(/\D/g, "");
  const rows = await db
    .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.email, phone: contacts.phone, groups: contacts.groups })
    .from(contacts)
    .where(
      term
        ? or(
            ilike(contacts.firstName, like),
            ilike(contacts.lastName, like),
            ilike(contacts.email, like),
            sql`(coalesce(${contacts.firstName}, '') || ' ' || coalesce(${contacts.lastName}, '')) ilike ${like}`,
            digits.length >= 3 ? ilike(contacts.phoneNormalized, `%${digits}%`) : undefined,
          )
        : undefined,
    )
    .orderBy(asc(sql`lower(coalesce(${contacts.firstName}, ${contacts.lastName}, ${contacts.email}, ''))`), asc(contacts.lastName))
    .limit(term ? 25 : 60);
  return rows.map((r) => ({ id: r.id, name: fullName(r), email: r.email, phone: r.phone, groups: r.groups }));
}

/** A contact's deals for the task panel's Deal box: open deals first, newest first. */
export async function contactDealsFor(contactId: string): Promise<{ id: string; name: string; open: boolean }[]> {
  await requireUser();
  const rows = await db
    .select({ id: schema.deals.id, name: schema.deals.name, kind: schema.stages.kind, createdAt: schema.deals.createdAt })
    .from(schema.deals)
    .innerJoin(schema.stages, eq(schema.deals.stageId, schema.stages.id))
    .where(eq(schema.deals.contactId, contactId))
    .orderBy(desc(schema.deals.createdAt));
  const deals = rows.map((r) => ({ id: r.id, name: r.name, open: r.kind !== "lost" }));
  return [...deals.filter((d) => d.open), ...deals.filter((d) => !d.open)];
}

/** How many contacts are in each group (shown in the group picker). */
export async function groupCounts(): Promise<Record<string, number>> {
  await requireUser();
  const rows = await db.execute<{ g: string; n: number }>(sql`select g, count(*)::int as n from ${contacts}, unnest(${contacts.groups}) as g group by g`);
  return Object.fromEntries(rows.map((r) => [r.g, Number(r.n)]));
}

/** Pipeline stages with how many deals (that have a contact) are in each, for the Deal stage menu. */
export async function stageRecipientCounts(): Promise<{ id: string; label: string; deals: number }[]> {
  await requireUser();
  return db
    .select({ id: schema.stages.id, label: schema.stages.label, deals: sql<number>`count(${deals.id})::int` })
    .from(schema.stages)
    .leftJoin(deals, and(eq(deals.stageId, schema.stages.id), sql`${deals.contactId} is not null`))
    .groupBy(schema.stages.id)
    .orderBy(asc(schema.stages.position));
}

export type ResolvedRecipients = {
  /** dealId: the deal that brought this contact in through a picked stage (used for {deal_name} and logging). */
  ready: { id: string; name: string; address: string; dealId?: string }[];
  skipped: { id: string; name: string; reason: string }[];
};

/** Turn picked contacts, groups and deal stages into one de-duplicated list of people to send to. */
export async function resolveTemplateRecipients(
  kind: "email" | "sms",
  contactIds: string[],
  groups: string[],
  stageIds: string[] = [],
  /** Typed email addresses. One that belongs to a contact is sent as that contact; the rest go to the bare address. */
  emails: string[] = [],
): Promise<ResolvedRecipients> {
  await requireUser();
  const isId = (id: string) => z.uuid().safeParse(id).success;
  const typed = kind === "email" ? [...new Set(emails.map((e) => e.trim().toLowerCase()))].filter((e) => EMAIL_RE.test(e)).slice(0, 200) : [];
  const typedContacts = typed.length
    ? await db.select({ id: contacts.id, email: contacts.email }).from(contacts).where(inArray(sql`lower(trim(${contacts.email}))`, typed))
    : [];
  const ids = [...contactIds, ...typedContacts.map((c) => c.id)].filter(isId);
  const gs = groups.filter(isContactGroup) as ContactGroup[];
  const sts = stageIds.filter(isId);
  // Contacts on deals in the picked stages, remembering which deal (most recently updated) brought them in.
  const stageDeal = new Map<string, string>();
  if (sts.length) {
    const rows = await db
      .select({ contactId: deals.contactId, dealId: deals.id })
      .from(deals)
      .where(and(inArray(deals.stageId, sts), sql`${deals.contactId} is not null`))
      .orderBy(desc(deals.updatedAt));
    for (const r of rows) if (r.contactId && !stageDeal.has(r.contactId)) stageDeal.set(r.contactId, r.dealId);
  }
  const stageContacts = [...stageDeal.keys()];
  const conds = [
    ids.length ? inArray(contacts.id, ids) : undefined,
    gs.length ? arrayOverlaps(contacts.groups, gs) : undefined,
    stageContacts.length ? inArray(contacts.id, stageContacts) : undefined,
  ].filter(Boolean);
  const out: ResolvedRecipients = { ready: [], skipped: [] };
  const seenAddress = new Set<string>();
  const rows = !conds.length ? [] : await db
    .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.email, phone: contacts.phone, phoneNormalized: contacts.phoneNormalized })
    .from(contacts)
    .where(or(...conds))
    .orderBy(asc(contacts.firstName), asc(contacts.lastName));
  for (const r of rows) {
    const name = fullName(r);
    const address = kind === "email" ? r.email?.trim().toLowerCase() : (r.phoneNormalized ?? normalizePhone(r.phone));
    if (!address || (kind === "email" && !EMAIL_RE.test(address)) || (kind === "sms" && address.replace(/\D/g, "").length < 10)) {
      out.skipped.push({ id: r.id, name, reason: kind === "email" ? "no email address" : "no phone number" });
    } else if (seenAddress.has(address)) {
      out.skipped.push({ id: r.id, name, reason: `same ${kind === "email" ? "email" : "number"} as another contact` });
    } else {
      seenAddress.add(address);
      out.ready.push({ id: r.id, name, address, ...(stageDeal.has(r.id) ? { dealId: stageDeal.get(r.id) } : {}) });
    }
  }
  // Typed addresses that aren't anyone's contact email.
  for (const address of typed) {
    if (seenAddress.has(address)) continue;
    seenAddress.add(address);
    out.ready.push({ id: `${TYPED_PREFIX}${address}`, name: address, address });
  }
  return out;
}

let inboxCache: { at: number; inboxes: QuoInbox[] } | null = null;
/** The Quo number this person texts from (their own from Settings > Texting, else the main line). */
async function defaultInboxId(ownId?: string | null) {
  if (!inboxCache || Date.now() - inboxCache.at > 5 * 60_000) inboxCache = { at: Date.now(), inboxes: await listQuoInboxes() };
  const inbox = pickDefaultInbox(inboxCache.inboxes, null, ownId);
  if (!inbox) throw new Error("No Quo number to text from.");
  return inbox.id;
}

/** Settings > Texting: pick the Quo number someone texts from. Anyone can set their own; admins can set anyone's. */
export async function setQuoNumber(userId: string, phoneNumberId: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  if (userId !== me.id && !isAdmin(me)) return { ok: false, error: "Only an admin can change someone else's number." };
  if (phoneNumberId) {
    const inboxes = await listQuoInboxes();
    if (!inboxes.some((i) => i.id === phoneNumberId)) return { ok: false, error: "That number isn't in Quo anymore. Refresh and pick again." };
  }
  await db.update(schema.users).set({ quoPhoneNumberId: phoneNumberId || null, updatedAt: new Date() }).where(eq(schema.users.id, userId));
  revalidatePath("/settings");
  return { ok: true };
}

/**
 * Send a template to one contact: fills in their merge fields, sends a separate email (Gmail) or text (Quo),
 * and logs it on the contact and on the given deal (else their most recent deal).
 */
export async function sendTemplateToContact(input: {
  kind: "email" | "sms";
  contactId: string;
  subject?: string;
  body: string;
  includeSignature?: boolean;
  track?: boolean;
  templateId?: string | null;
  /** Copied on the email (template Cc), e.g. a colleague. */
  cc?: string[];
  /** Prefer this deal (it must belong to the contact), e.g. the one in the stage the template was sent to. */
  dealId?: string | null;
  /** Email only: send at this time (ISO) instead of now ("Schedule send"). */
  sendAt?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const user = await requireUser();
    const [c] = await db.select().from(contacts).where(eq(contacts.id, input.contactId));
    if (!c) return { ok: false, error: "Contact not found" };
    const [deal] = await db
      .select({ id: deals.id, name: deals.name })
      .from(deals)
      .where(eq(deals.contactId, c.id))
      .orderBy(input.dealId && z.uuid().safeParse(input.dealId).success ? sql`${deals.id} = ${input.dealId} desc` : sql`1`, desc(deals.updatedAt))
      .limit(1);
    const merge: MergeValues = {
      first_name: c.firstName,
      last_name: c.lastName,
      full_name: [c.firstName, c.lastName].filter(Boolean).join(" "),
      email: c.email,
      phone: c.phone,
      city: c.city,
      deal_name: deal?.name,
      my_first_name: user.name.split(/\s+/)[0],
      my_name: user.name,
    };
    if (input.kind === "email" && input.sendAt) {
      const when = new Date(input.sendAt);
      if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() - 60_000) return { ok: false, error: "Pick a time in the future." };
      if (!user.gmailRefreshToken) return { ok: false, error: "Connect Gmail in Settings before sending." };
      const to = c.email?.trim().toLowerCase();
      if (!to || !EMAIL_RE.test(to)) return { ok: false, error: "No email address" };
      const payload = {
        contactId: c.id,
        subject: input.subject,
        body: input.body,
        includeSignature: input.includeSignature ?? true,
        track: input.track ?? true,
        templateId: input.templateId ?? null,
        cc: input.cc ?? [],
        dealId: deal?.id ?? null,
      };
      await db.insert(schema.scheduledEmails).values({
        ownerId: user.id,
        kind: "template",
        sendAt: when,
        subject: fillMergeFields(input.subject ?? "", merge).trim() || null,
        toList: to,
        payload,
        contactId: c.id,
        dealId: deal?.id ?? null,
      });
    } else if (input.kind === "email") {
      await sendTemplateEmailAs(user, { ...input, dealId: deal?.id ?? input.dealId });
    } else {
      const to = c.phoneNormalized ?? normalizePhone(c.phone);
      if (!to || to.replace(/\D/g, "").length < 10) return { ok: false, error: "No phone number" };
      const content = fillMergeFields(input.body, merge).trim().slice(0, 1600);
      if (!content) return { ok: false, error: "Write a message first." };
      const sent = await sendQuoText({ from: await defaultInboxId(user.quoPhoneNumberId), to, content });
      await upsertQuoMessage(db, sent);
      await db
        .update(activities)
        .set({ ownerId: user.id, contactId: c.id, dealId: deal?.id ?? null, updatedAt: new Date() })
        .where(eq(activities.externalId, `quo:sms:${sent.id}`));
    }
    revalidateRecord(c.id, deal?.id ?? null);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't send" };
  }
}

/**
 * Email a template to a typed address that isn't a CRM contact. Merge fields about the contact are left
 * blank (so {first_name} becomes "there"). It's still logged as an email activity, just with no contact.
 */
export async function sendTemplateToAddress(input: {
  address: string;
  subject?: string;
  body: string;
  includeSignature?: boolean;
  track?: boolean;
  templateId?: string | null;
  cc?: string[];
  sendAt?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const user = await requireUser();
    if (!user.gmailRefreshToken) return { ok: false, error: "Connect Gmail in Settings before sending." };
    const to = input.address.trim().toLowerCase();
    if (!EMAIL_RE.test(to)) return { ok: false, error: "That email address doesn't look right" };
    const merge: MergeValues = { email: to, my_first_name: user.name.split(/\s+/)[0], my_name: user.name };
    const subject = fillMergeFields(input.subject ?? "", merge).trim();
    if (!subject) return { ok: false, error: "Add a subject." };
    const bodyHtml = cleanEmailHtml(fillMergeFields(input.body, merge, { html: true })) ?? "";
    const cc = [...new Set((input.cc ?? []).map((e) => e.trim().toLowerCase()))].filter((e) => EMAIL_RE.test(e) && e !== to).slice(0, 10);
    const payload: ComposePayload = {
      to: [to],
      cc,
      bcc: [],
      subject,
      bodyHtml,
      includeSignature: input.includeSignature ?? true,
      track: input.track ?? true,
      attachments: [],
      contactId: null,
      dealId: null,
      followUp: null,
      completeTaskId: null,
      confidential: null,
    };
    if (input.sendAt) {
      const when = new Date(input.sendAt);
      if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() - 60_000) return { ok: false, error: "Pick a time in the future." };
      await db.insert(schema.scheduledEmails).values({
        ownerId: user.id,
        kind: "compose",
        sendAt: when,
        subject,
        toList: to,
        payload: payload as unknown as Record<string, unknown>,
        contactId: null,
        dealId: null,
      });
    } else {
      await runCompose(user, payload);
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't send" };
  }
}

/** Pull a contact's Quo calls (with summaries) when their record is opened. Quiet on failure. */
export async function syncQuoCallsFor(contactId: string): Promise<{ synced: number }> {
  await requireUser();
  try {
    const r = await syncContactCalls(contactId);
    // Then let Claude summarize any of this contact's calls that have a transcript but no summary yet.
    const ai = await summarizePendingCalls({ contactId, limit: 2, budgetMs: 15_000 }).catch(() => ({ summarized: 0 }));
    const synced = r.synced + ai.summarized;
    if (synced) revalidatePath(`/contacts/${contactId}`);
    return { synced };
  } catch (e) {
    console.warn("[quo calls] sync failed", e instanceof Error ? e.message : e);
    return { synced: 0 };
  }
}

/** Log this contact's emails from the signed-in user's Gmail (ones sent or received outside the CRM). */
export async function syncGmailFor(contactId: string): Promise<{ logged: number }> {
  const user = await requireUser();
  try {
    const r = await syncContactGmail(user, contactId);
    if (r.logged) revalidatePath(`/contacts/${contactId}`);
    return { logged: r.logged };
  } catch (e) {
    console.warn("[gmail sync] contact sync failed", e instanceof Error ? e.message : e);
    return { logged: 0 };
  }
}

const stageSchema = z.object({
  id: z.uuid().nullable(),
  label: z.string().trim().min(1, "Give the stage a name").max(80),
  probability: z.number().min(0).max(100),
  kind: z.enum(["open", "won", "lost"]),
  hidden: z.boolean(),
  /** Board tab the stage belongs to (new stages only). */
  pipeline: z.string().optional(),
  /** New stages only: put it right after this stage (null = at the end). */
  afterId: z.uuid().nullable().optional(),
});

/** Create or edit a pipeline stage from the Deals board. */
export async function saveStage(input: z.input<typeof stageSchema>): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  await requireUser();
  const parsed = stageSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the stage details." };
  const s = parsed.data;
  const { stages } = schema;
  const pipeline = s.id
    ? ((await db.select({ p: stages.pipeline }).from(stages).where(eq(stages.id, s.id)))[0]?.p ?? "buyers")
    : pipelineKey(s.pipeline);
  const dupe = await db.query.stages.findFirst({
    where: and(sql`lower(${stages.label}) = ${s.label.toLowerCase()}`, eq(stages.pipeline, pipeline), s.id ? sql`${stages.id} <> ${s.id}` : undefined),
  });
  if (dupe) return { ok: false, error: "There's already a stage with that name." };
  const fields = { label: s.label, probability: s.probability / 100, kind: s.kind, hidden: s.hidden };
  let id = s.id;
  if (id) {
    await db.update(stages).set(fields).where(eq(stages.id, id));
  } else {
    id = await db.transaction(async (tx) => {
      const all = await tx.select({ id: stages.id, position: stages.position }).from(stages).orderBy(asc(stages.position));
      const after = s.afterId ? all.find((x) => x.id === s.afterId) : undefined;
      const position = after ? after.position + 1 : (all.at(-1)?.position ?? -1) + 1;
      if (after) await tx.update(stages).set({ position: sql`${stages.position} + 1` }).where(sql`${stages.position} >= ${position}`);
      const [row] = await tx.insert(stages).values({ ...fields, position, pipeline }).returning({ id: stages.id });
      return row!.id;
    });
  }
  revalidatePath("/deals");
  revalidatePath("/");
  return { ok: true, id };
}

/** How many deals sit in a stage (all owners and filters), for the delete check. */
export async function stageDealCount(stageId: string): Promise<number> {
  await requireUser();
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(deals).where(eq(deals.stageId, stageId));
  return r?.n ?? 0;
}

/** Delete a stage. Its deals (and their stage history) move to `moveToId` first. */
export async function deleteStage(stageId: string, moveToId: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireUser();
  const { stages } = schema;
  const count = await stageDealCount(stageId);
  if (count > 0 && !moveToId) return { ok: false, error: `Pick a stage to move its ${count} deal${count === 1 ? "" : "s"} to.` };
  if (moveToId === stageId) return { ok: false, error: "Pick a different stage to move the deals to." };
  const total = await db.select({ id: stages.id }).from(stages);
  const [own] = await db.select({ p: stages.pipeline }).from(stages).where(eq(stages.id, stageId));
  if (total.length <= 1 || (await db.select({ id: stages.id }).from(stages).where(eq(stages.pipeline, own?.p ?? "buyers"))).length <= 1)
    return { ok: false, error: "The pipeline needs at least one stage." };
  await db.transaction(async (tx) => {
    if (moveToId) {
      const now = new Date();
      const moving = await tx.select({ id: deals.id }).from(deals).where(eq(deals.stageId, stageId));
      if (moving.length) {
        const ids = moving.map((d) => d.id);
        await tx.update(stageHistory).set({ exitedAt: now }).where(and(inArray(stageHistory.dealId, ids), isNull(stageHistory.exitedAt)));
        await tx.insert(stageHistory).values(ids.map((dealId) => ({ dealId, stageId: moveToId, enteredAt: now })));
        await tx.update(deals).set({ stageId: moveToId, stageEnteredAt: now, updatedAt: now }).where(inArray(deals.id, ids));
      }
      // Past history in the old stage now points at the new one, so nothing references the deleted stage.
      await tx.update(stageHistory).set({ stageId: moveToId }).where(eq(stageHistory.stageId, stageId));
    } else {
      await tx.delete(stageHistory).where(eq(stageHistory.stageId, stageId));
    }
    await tx.delete(stages).where(eq(stages.id, stageId));
  });
  revalidatePath("/deals");
  revalidatePath("/");
  return { ok: true };
}

/** The invitation email: who invited them and how to sign in. Sent from the inviter's Gmail. */
async function sendInvite(inviter: Awaited<ReturnType<typeof requireUser>>, invitee: { email: string; name: string }) {
  if (!inviter.gmailRefreshToken) throw new Error("Connect your Gmail above first, so the invite can be sent from it.");
  const base = (await appBaseUrl()) ?? "";
  const link = `${base}/signin`;
  const hi = invitee.name && invitee.name !== invitee.email ? `Hi ${invitee.name.split(/\s+/)[0]},` : "Hi,";
  const text = `${hi}\n\n${inviter.name} added you to ${brand.appName}.\n\nSign in here with your Google account (${invitee.email}):\n${link}\n\nOnce you're in, open Settings to connect your Gmail and set up your booking page.\n\n${inviter.name}`;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px"><p>${esc(hi)}</p><p>${esc(inviter.name)} added you to ${esc(brand.appName)}.</p><p><a href="${link}" style="display:inline-block;background:${brand.colors.primary};color:#fff;padding:10px 20px;border-radius:999px;text-decoration:none;font-weight:bold">Sign in to the CRM</a></p><p>Use your Google account <b>${esc(invitee.email)}</b>. Once you're in, open Settings to connect your Gmail and set up your booking page.</p>${cleanEmailHtml(inviter.emailSignature) ?? `<p>${esc(inviter.name)}</p>`}</div>`;
  await sendGmail(inviter, { from: inviter.gmailAddress ?? inviter.email, fromName: inviter.name, to: [invitee.email], subject: `You're invited to ${brand.appName}`, text, html });
}

type Result = { ok: true; message?: string } | { ok: false; error: string };

/** Settings > Team: add someone (admins only) and email them a sign-in link. */
export async function inviteTeammate(form: FormData): Promise<Result> {
  const me = await requireUser();
  if (!isAdmin(me)) return { ok: false, error: "Only admins can add people." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const name = String(form.get("name") ?? "").trim().slice(0, 100);
  if (!EMAIL_RE.test(email)) return { ok: false, error: "Enter a valid email address." };
  const existing = await db.query.users.findFirst({ where: sql`lower(${schema.users.email}) = ${email}` });
  if (existing) return { ok: false, error: `${email} already has access.` };
  const [created] = await db.insert(schema.users).values({ email, name: name || email }).returning();
  revalidatePath("/settings");
  try {
    await sendInvite(me, created!);
    return { ok: true, message: `Invite sent to ${email}.` };
  } catch (e) {
    return { ok: true, message: `${email} was added, but the invite email didn't send: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export async function resendInvite(userId: string): Promise<Result> {
  const me = await requireUser();
  if (!isAdmin(me)) return { ok: false, error: "Only admins can send invites." };
  const u = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
  if (!u) return { ok: false, error: "That account no longer exists." };
  try {
    await sendInvite(me, u);
    return { ok: true, message: `Invite sent to ${u.email}.` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Remove someone's account (admins only). Their records stay; anything they owned becomes unassigned. */
export async function removeTeammate(userId: string): Promise<Result> {
  const me = await requireUser();
  if (!isAdmin(me)) return { ok: false, error: "Only admins can remove people." };
  const u = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
  if (!u) return { ok: true };
  if (u.id === me.id) return { ok: false, error: "You can't remove your own account." };
  if (isAdminEmail(u.email)) return { ok: false, error: "Admins can't be removed here." };
  await db.delete(schema.users).where(eq(schema.users.id, u.id));
  revalidatePath("/settings");
  return { ok: true, message: `${u.email} was removed.` };
}

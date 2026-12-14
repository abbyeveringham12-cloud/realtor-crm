"use server";

import { and, asc, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { linkActivitiesByPhone } from "@/lib/contact-links";
import { isMissingTable, type OptionKind } from "@/lib/contact-options";
import { LEAD_STATUSES } from "@/components/contact-form";
import { fullName } from "@/lib/format";
import { normalizePhone } from "@/lib/phone";
import { currentUser } from "@/lib/session";
import { moveDeal } from "@/lib/actions";

const { contacts, deals, contactOptions } = schema;

export type SaveResult = { ok: true; value: string | null } | { ok: false; error: string };

async function requireUser() {
  const user = await currentUser();
  if (!user) throw new Error("Not signed in");
  return user;
}

const clean = (raw: string | null | undefined, max = 200) => {
  const s = (raw ?? "").trim().slice(0, max);
  return s === "" ? null : s;
};

// ---------------------------------------------------------------------------------------------------
// Contact fields, saved one at a time as they are edited on the contact page.

const CONTACT_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "lifecycleStage",
  "leadStatus",
  "leadSource",
  "ownerId",
  "address",
  "city",
  "message",
  "propertyType",
  "bedrooms",
  "rentalInterest",
  "currentlyRenting",
  "price",
  "timeframe",
  "financing",
  "background",
  "occupation",
  "birthday",
  "kidsNames",
  "pets",
  "referredBy",
  "referredDeals",
] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

export async function saveContactField(contactId: string, field: ContactField, raw: string | null): Promise<SaveResult> {
  await requireUser();
  if (!CONTACT_FIELDS.includes(field)) return { ok: false, error: "That field can't be edited here." };
  let value = clean(raw, field === "message" || field === "background" || field === "financing" ? 4000 : 200);
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (field === "email" && value) {
    value = value.toLowerCase();
    if (!z.email().safeParse(value).success) return { ok: false, error: "That doesn't look like an email address." };
  }
  if (field === "ownerId" && value && !z.uuid().safeParse(value).success) return { ok: false, error: "Pick an owner from the list." };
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

// ---------------------------------------------------------------------------------------------------
// Deal fields, saved one at a time as they are edited on the deal page.

const DEAL_FIELDS = {
  name: z.string().min(1, "A deal needs a name."),
  stageId: z.uuid(),
  dealType: z.enum(["inbound", "outbound"]).nullable(),
  contactId: z.uuid().nullable(),
  ownerId: z.uuid().nullable(),
  revenueMin: z.string().regex(/^\d+(\.\d+)?$/, "Enter a number, like 45000.").nullable(),
  revenueMax: z.string().regex(/^\d+(\.\d+)?$/, "Enter a number, like 45000.").nullable(),
  closeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.").nullable(),
  address: z.string().nullable(),
  propertyType: z.enum(["sfh", "duplex", "condo", "townhome", "acreage", "basement_suite"]).nullable(),
  bedrooms: z.coerce.number().int().min(1).max(10).nullable(),
  bathrooms: z.coerce.number().int().min(1).max(10).nullable(),
  parking: z.enum(["yes", "no"]).nullable(),
  furnishing: z.enum(["furnished", "unfurnished", "partly"]).nullable(),
  guestCount: z.coerce.number().int().min(1).max(16).nullable(),
  nextStep: z.string().nullable(),
  description: z.string().nullable(),
  price: z.string().regex(/^\d+(\.\d+)?$/, "Enter a number, like 450000.").nullable(),
  commission: z.string().regex(/^\d+(\.\d+)?$/, "Enter a number, like 9500.").nullable(),
  earnestMoneyDue: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.").nullable(),
  mutualAcceptance: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.").nullable(),
  dueDiligence: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.").nullable(),
  finalWalkthrough: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.").nullable(),
  possession: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.").nullable(),
  agentSplit: z.string().nullable(),
  teamSplit: z.string().nullable(),
} as const;
const DATE_FIELDS = new Set<string>(["closeDate", "earnestMoneyDue", "mutualAcceptance", "dueDiligence", "finalWalkthrough", "possession"]);
export type DealField = keyof typeof DEAL_FIELDS;

export async function saveDealField(dealId: string, field: DealField, raw: string | null): Promise<SaveResult> {
  await requireUser();
  const fieldSchema = DEAL_FIELDS[field];
  if (!fieldSchema) return { ok: false, error: "That field can't be edited here." };
  let value = clean(raw, field === "description" ? 4000 : 300);
  if (field === "revenueMin" || field === "revenueMax" || field === "price" || field === "commission") value = value ? value.replace(/[$,\s]/g, "") : null;
  if (field === "name" && !value) return { ok: false, error: "A deal needs a name." };
  if (field === "stageId" && !value) return { ok: false, error: "Pick a stage." };
  const parsed = fieldSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "That value isn't valid." };

  const [existing] = await db.select().from(deals).where(eq(deals.id, dealId));
  if (!existing) return { ok: false, error: "This deal no longer exists." };

  if (field === "stageId") {
    if (existing.stageId !== value) await moveDeal(dealId, value!, existing.sortOrder);
  } else {
    let dbValue: unknown = parsed.data;
    if (field === "parking") dbValue = value === null ? null : value === "yes";
    if (DATE_FIELDS.has(field)) dbValue = value ? new Date(`${value}T12:00:00`) : null;
    // Commission is the deal's revenue figure (dashboard, goals and lifetime value read it from there).
    const set = field === "commission" ? { revenueMin: value, revenueMax: value } : { [field]: dbValue };
    await db.update(deals).set({ ...set, updatedAt: new Date() }).where(eq(deals.id, dealId));
  }
  revalidatePath(`/deals/${dealId}`);
  revalidatePath("/deals");
  if (field === "contactId") {
    if (existing.contactId) revalidatePath(`/contacts/${existing.contactId}`);
    if (value) revalidatePath(`/contacts/${value}`);
  }
  return { ok: true, value };
}

// ---------------------------------------------------------------------------------------------------
// Editable Groups and Lead source lists.

type OptionResult = { ok: true; value?: string } | { ok: false; error: string };
const NEEDS_UPDATE = "The database needs a quick update before these lists can be edited.";

const slug = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50) || "group";

function revalidateLists() {
  revalidatePath("/contacts", "layout");
  revalidatePath("/templates", "layout");
}

async function guard(fn: () => Promise<OptionResult>): Promise<OptionResult> {
  await requireUser();
  try {
    return await fn();
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: NEEDS_UPDATE };
    throw e;
  }
}

export async function addContactOption(kind: OptionKind, rawLabel: string): Promise<OptionResult> {
  return guard(async () => {
    if (kind !== "group" && kind !== "lead_source" && kind !== "lead_status") return { ok: false, error: "Unknown list." };
    const label = clean(rawLabel, 60);
    if (!label) return { ok: false, error: "Type a name first." };
    const existing = await db.select().from(contactOptions).where(eq(contactOptions.kind, kind));
    const builtIn = kind === "lead_status" ? LEAD_STATUSES : [];
    if ([...existing.map((o) => o.label), ...builtIn].some((l) => l.toLowerCase() === label.toLowerCase())) return { ok: false, error: `"${label}" is already on the list.` };
    let value = kind === "group" ? slug(label) : label;
    if (kind === "group") {
      const taken = new Set(existing.map((o) => o.value));
      for (let n = 2; taken.has(value); n++) value = `${slug(label)}-${n}`;
    }
    const position = existing.reduce((m, o) => Math.max(m, o.position), -1) + 1;
    await db.insert(contactOptions).values({ kind, value, label, position });
    revalidateLists();
    return { ok: true, value };
  });
}

export async function renameContactOption(id: string, rawLabel: string): Promise<OptionResult> {
  return guard(async () => {
    const label = clean(rawLabel, 60);
    if (!label) return { ok: false, error: "The name can't be blank." };
    const [opt] = await db.select().from(contactOptions).where(eq(contactOptions.id, id));
    if (!opt) return { ok: false, error: "That item was already removed." };
    if (opt.label === label) return { ok: true };
    const [clash] = await db
      .select({ id: contactOptions.id })
      .from(contactOptions)
      .where(and(eq(contactOptions.kind, opt.kind), ne(contactOptions.id, id), sql`lower(${contactOptions.label}) = ${label.toLowerCase()}`));
    if (clash) return { ok: false, error: `"${label}" is already on the list.` };
    await db.transaction(async (tx) => {
      if (opt.kind === "lead_source" || opt.kind === "lead_status") {
        // Contacts store the source / stage text itself, so move them to the new name.
        if (opt.kind === "lead_source") await tx.update(contacts).set({ leadSource: label, updatedAt: new Date() }).where(eq(contacts.leadSource, opt.value));
        else await tx.update(contacts).set({ leadStatus: label, updatedAt: new Date() }).where(eq(contacts.leadStatus, opt.value));
        await tx.update(contactOptions).set({ value: label, label, updatedAt: new Date() }).where(eq(contactOptions.id, id));
      } else {
        await tx.update(contactOptions).set({ label, updatedAt: new Date() }).where(eq(contactOptions.id, id));
      }
    });
    revalidateLists();
    return { ok: true };
  });
}

/** How many contacts use a group or lead source (shown before removing it). */
export async function contactOptionUsage(id: string): Promise<number> {
  await requireUser();
  const [opt] = await db.select().from(contactOptions).where(eq(contactOptions.id, id));
  if (!opt) return 0;
  const where =
    opt.kind === "group" ? sql`${opt.value} = any(${contacts.groups})` : opt.kind === "lead_status" ? eq(contacts.leadStatus, opt.value) : eq(contacts.leadSource, opt.value);
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(contacts).where(where);
  return Number(row?.n ?? 0);
}

/** Remove a group (contacts leave it) or a lead source (contacts using it go back to blank). */
export async function removeContactOption(id: string): Promise<OptionResult> {
  return guard(async () => {
    const [opt] = await db.select().from(contactOptions).where(eq(contactOptions.id, id));
    if (!opt) return { ok: true };
    await db.transaction(async (tx) => {
      if (opt.kind === "group") {
        await tx
          .update(contacts)
          .set({ groups: sql`array_remove(${contacts.groups}, ${opt.value})`, updatedAt: new Date() })
          .where(sql`${opt.value} = any(${contacts.groups})`);
      } else if (opt.kind === "lead_status") {
        await tx.update(contacts).set({ leadStatus: null, updatedAt: new Date() }).where(eq(contacts.leadStatus, opt.value));
      } else {
        await tx.update(contacts).set({ leadSource: null, updatedAt: new Date() }).where(eq(contacts.leadSource, opt.value));
      }
      await tx.delete(contactOptions).where(eq(contactOptions.id, id));
    });
    revalidateLists();
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------------------------------
// Merge two contacts that are really the same person.

const MERGE_FILL = [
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
  "ownerId",
  "hubspotId",
  "quoContactId",
] as const;

export type MergePreview = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  counts: { activities: number; deals: number; agreements: number };
};

/** What would move if this contact were merged (shown in the Merge window). */
export async function mergePreview(contactId: string): Promise<MergePreview | null> {
  await requireUser();
  const [c] = await db.select().from(contacts).where(eq(contacts.id, contactId));
  if (!c) return null;
  const count = async (table: typeof schema.activities | typeof schema.deals | typeof schema.agreements) => {
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(table).where(eq(table.contactId, contactId));
    return Number(row?.n ?? 0);
  };
  const [a, d, g] = await Promise.all([count(schema.activities), count(schema.deals), count(schema.agreements)]);
  return { id: c.id, name: fullName(c), email: c.email, phone: c.phone, counts: { activities: a, deals: d, agreements: g } };
}

/**
 * Merge `mergeId` into `keepId`: every activity (emails, texts, calls, notes, tasks), deal, agreement,
 * and scheduled email moves to the kept contact, groups are combined, blank fields on the
 * kept contact are filled from the other one, and the other contact is deleted.
 */
export async function mergeContacts(keepId: string, mergeId: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const user = await requireUser();
  if (!z.uuid().safeParse(keepId).success || !z.uuid().safeParse(mergeId).success) return { ok: false, error: "Pick a contact to merge." };
  if (keepId === mergeId) return { ok: false, error: "Pick a different contact. That's this one." };

  const result = await db.transaction(async (tx) => {
    const [keep] = await tx.select().from(contacts).where(eq(contacts.id, keepId));
    const [other] = await tx.select().from(contacts).where(eq(contacts.id, mergeId));
    if (!keep || !other) return { ok: false as const, error: "One of these contacts no longer exists." };

    const now = new Date();
    for (const t of [schema.activities, schema.deals, schema.agreements, schema.scheduledEmails]) {
      await tx.update(t).set({ contactId: keepId }).where(eq(t.contactId, mergeId));
    }
    // Extra-contact links on deals move across too (skipped until the deal_contacts table exists).
    const [{ has }] = (await tx.execute(sql`select to_regclass('public.deal_contacts') is not null as has`)) as unknown as { has: boolean }[];
    if (has) {
      await tx.execute(sql`insert into deal_contacts (deal_id, contact_id, created_at)
        select deal_id, ${keepId}, created_at from deal_contacts where contact_id = ${mergeId}
        on conflict do nothing`);
      await tx.execute(sql`delete from deal_contacts where contact_id = ${mergeId}`);
      await tx.execute(sql`delete from deal_contacts dc using deals d where dc.deal_id = d.id and d.contact_id = ${keepId} and dc.contact_id = ${keepId}`);
    }

    const patch: Record<string, unknown> = { updatedAt: now };
    for (const f of MERGE_FILL) if (keep[f] == null && other[f] != null) patch[f] = other[f];
    patch.groups = [...new Set([...keep.groups, ...other.groups])];
    if (other.createdAt < keep.createdAt) patch.createdAt = other.createdAt;
    if (patch.phone) patch.phoneNormalized = normalizePhone(patch.phone as string);

    // Remove the other record first so a unique HubSpot id can move across.
    await tx.delete(contacts).where(eq(contacts.id, mergeId));
    await tx.update(contacts).set(patch).where(eq(contacts.id, keepId));

    const kept = { ...keep, ...patch } as typeof keep;
    const extras = [
      other.email && other.email.toLowerCase() !== (kept.email ?? "").toLowerCase() ? `Email: ${other.email}` : null,
      other.phone && normalizePhone(other.phone) !== kept.phoneNormalized ? `Phone: ${other.phone}` : null,
      other.address && other.address !== kept.address ? `Address: ${other.address}` : null,
      other.message && other.message !== kept.message ? `Message: ${other.message}` : null,
    ].filter(Boolean);
    await tx.insert(schema.activities).values({
      type: "note",
      subject: `Merged with ${fullName(other)}`,
      body: [`${fullName(other)} was merged into this contact by ${user.name}. Their activity, deals and tasks are now here.`, ...(extras.length ? ["", "Details from the merged record that differ:", ...extras] : [])].join("\n"),
      contactId: keepId,
      ownerId: user.id,
      occurredAt: now,
      metadata: { source: "merge", mergedContactId: mergeId },
    });
    if (kept.phoneNormalized) await linkActivitiesByPhone(tx, keepId, kept.phoneNormalized);
    return { ok: true as const, id: keepId };
  });

  revalidatePath("/contacts");
  revalidatePath(`/contacts/${keepId}`);
  revalidatePath("/deals");
  return result;
}

/** Contacts matching a search, for the Merge picker. */
export async function searchMergeCandidates(q: string, excludeId: string): Promise<{ id: string; name: string; email: string | null; phone: string | null }[]> {
  await requireUser();
  const term = q.trim();
  if (!term) return [];
  const like = `%${term.replace(/[%_]/g, "")}%`;
  const digits = term.replace(/\D/g, "");
  const rows = await db
    .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.email, phone: contacts.phone })
    .from(contacts)
    .where(
      and(
        ne(contacts.id, excludeId),
        sql`(coalesce(${contacts.firstName},'') || ' ' || coalesce(${contacts.lastName},'') ilike ${like} or ${contacts.email} ilike ${like}${
          digits.length >= 4 ? sql` or ${contacts.phoneNormalized} like ${`%${digits}%`}` : sql``
        })`,
      ),
    )
    .orderBy(asc(contacts.firstName), asc(contacts.lastName))
    .limit(8);
  return rows.map((r) => ({ id: r.id, name: fullName(r), email: r.email, phone: r.phone }));
}

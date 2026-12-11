"use server";

import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { isMissingTable } from "@/lib/contact-options";
import { fullName } from "@/lib/format";
import { currentUser } from "@/lib/session";

const { contacts, deals, stages, dealContacts } = schema;

async function requireUser() {
  const user = await currentUser();
  if (!user) throw new Error("Not signed in");
  return user;
}

export type QuickResult =
  | { kind: "contact"; id: string; name: string; detail: string | null }
  | { kind: "deal"; id: string; name: string; detail: string | null };

/** Top-right search box: contacts and deals that match what's typed so far. */
export async function quickSearch(q: string): Promise<{ contacts: QuickResult[]; deals: QuickResult[] }> {
  await requireUser();
  const term = q.trim();
  if (!term) return { contacts: [], deals: [] };
  const like = `%${term.replace(/[%_\\]/g, "")}%`;
  const starts = `${term.replace(/[%_\\]/g, "")}%`;
  const digits = term.replace(/\D/g, "");
  const nameSql = sql`(coalesce(${contacts.firstName}, '') || ' ' || coalesce(${contacts.lastName}, ''))`;
  const [c, d] = await Promise.all([
    db
      .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.email, phone: contacts.phone })
      .from(contacts)
      .where(
        or(
          sql`${nameSql} ilike ${like}`,
          ilike(contacts.email, like),
          digits.length >= 4 ? ilike(contacts.phoneNormalized, `%${digits}%`) : undefined,
        ),
      )
      // Names that start with what's typed come first.
      .orderBy(sql`case when ${contacts.firstName} ilike ${starts} or ${contacts.lastName} ilike ${starts} or ${nameSql} ilike ${starts} then 0 else 1 end`, asc(contacts.firstName), asc(contacts.lastName))
      .limit(6),
    db
      .select({ id: deals.id, name: deals.name, stageLabel: stages.label })
      .from(deals)
      .innerJoin(stages, eq(deals.stageId, stages.id))
      .where(ilike(deals.name, like))
      .orderBy(sql`case when ${deals.name} ilike ${starts} then 0 else 1 end`, desc(deals.updatedAt))
      .limit(6),
  ]);
  return {
    contacts: c.map((r) => ({ kind: "contact", id: r.id, name: fullName(r), detail: r.email ?? r.phone })),
    deals: d.map((r) => ({ kind: "deal", id: r.id, name: r.name, detail: r.stageLabel })),
  };
}

/** Email To/Cc suggestions: contacts with an email that match a name or address. */
export async function suggestEmails(q: string): Promise<{ id: string; name: string; email: string }[]> {
  await requireUser();
  const term = q.trim();
  if (!term) return [];
  const like = `%${term.replace(/[%_\\]/g, "")}%`;
  const rows = await db
    .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.email })
    .from(contacts)
    .where(
      and(
        sql`coalesce(${contacts.email}, '') <> ''`,
        or(sql`(coalesce(${contacts.firstName}, '') || ' ' || coalesce(${contacts.lastName}, '')) ilike ${like}`, ilike(contacts.email, like)),
      ),
    )
    .orderBy(asc(contacts.firstName), asc(contacts.lastName))
    .limit(8);
  return rows.map((r) => ({ id: r.id, name: fullName(r), email: r.email! }));
}

type Result = { ok: true } | { ok: false; error: string };
const MISSING = "Adding more contacts needs a quick database update. It will work once that's done.";

/** Add another contact to a deal (the main contact stays as it is). */
export async function addDealContact(dealId: string, contactId: string): Promise<Result> {
  await requireUser();
  if (!z.uuid().safeParse(dealId).success || !z.uuid().safeParse(contactId).success) return { ok: false, error: "Pick a contact." };
  const [deal] = await db.select({ contactId: deals.contactId }).from(deals).where(eq(deals.id, dealId));
  if (!deal) return { ok: false, error: "This deal no longer exists." };
  try {
    if (!deal.contactId) {
      // No main contact yet: the first one added becomes it.
      await db.update(deals).set({ contactId, updatedAt: new Date() }).where(eq(deals.id, dealId));
    } else if (deal.contactId !== contactId) {
      await db.insert(dealContacts).values({ dealId, contactId }).onConflictDoNothing();
    }
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: MISSING };
    throw e;
  }
  revalidatePath(`/deals/${dealId}`);
  revalidatePath(`/contacts/${contactId}`);
  return { ok: true };
}

export async function removeDealContact(dealId: string, contactId: string): Promise<Result> {
  await requireUser();
  if (!z.uuid().safeParse(dealId).success || !z.uuid().safeParse(contactId).success) return { ok: false, error: "Pick a contact." };
  try {
    await db.delete(dealContacts).where(and(eq(dealContacts.dealId, dealId), eq(dealContacts.contactId, contactId)));
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: MISSING };
    throw e;
  }
  revalidatePath(`/deals/${dealId}`);
  revalidatePath(`/contacts/${contactId}`);
  return { ok: true };
}

/** Swap an extra contact in as the deal's main contact (the old main one stays on the deal as an extra). */
export async function makeMainDealContact(dealId: string, contactId: string): Promise<Result> {
  await requireUser();
  if (!z.uuid().safeParse(dealId).success || !z.uuid().safeParse(contactId).success) return { ok: false, error: "Pick a contact." };
  try {
    await db.transaction(async (tx) => {
      const [deal] = await tx.select({ contactId: deals.contactId }).from(deals).where(eq(deals.id, dealId));
      if (!deal || deal.contactId === contactId) return;
      await tx.delete(dealContacts).where(and(eq(dealContacts.dealId, dealId), eq(dealContacts.contactId, contactId)));
      if (deal.contactId) await tx.insert(dealContacts).values({ dealId, contactId: deal.contactId }).onConflictDoNothing();
      await tx.update(deals).set({ contactId, updatedAt: new Date() }).where(eq(deals.id, dealId));
    });
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, error: MISSING };
    throw e;
  }
  revalidatePath(`/deals/${dealId}`);
  revalidatePath("/deals");
  return { ok: true };
}

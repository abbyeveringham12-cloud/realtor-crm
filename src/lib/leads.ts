import { leadSources } from "@brand";
import { eq, or } from "drizzle-orm";
import type { db as Db } from "@/db";
import { schema } from "@/db";
import { linkActivitiesByPhone } from "@/lib/contact-links";
import { normalizePhone } from "@/lib/phone";

type Tx = Parameters<Parameters<typeof Db.transaction>[0]>[0];

export type LeadInput = {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  /** Record source shown on the contact, e.g. "Intake" or "Booking page". */
  source?: string | null;
  leadSource?: string | null;
  address?: string | null;
  city?: string | null;
  message?: string | null;
  propertyType?: string | null;
  rentalInterest?: string | null;
  currentlyRenting?: string | null;
  bedrooms?: string | null;
};

/**
 * Find the contact by email, then phone, and fill in blanks (never overwriting what was typed in
 * the CRM), or create a new lead. The Message column always takes the latest inquiry.
 */
export async function upsertLead(tx: Tx, b: LeadInput) {
  const firstName = b.firstName?.trim() || null;
  const lastName = b.lastName?.trim() || null;
  const email = b.email?.trim().toLowerCase() || null;
  const phone = b.phone?.trim() || null;
  const phoneNormalized = normalizePhone(phone);
  const fields = {
    propertyType: b.propertyType ?? null,
    rentalInterest: b.rentalInterest ?? null,
    currentlyRenting: b.currentlyRenting ?? null,
    bedrooms: b.bedrooms ?? null,
    address: b.address?.trim() || null,
    city: b.city?.trim() || null,
    leadSource: b.leadSource?.trim() || null,
  };
  const message = b.message?.trim() || null;

  const match =
    email || phoneNormalized
      ? await tx.query.contacts.findFirst({
          where: or(
            email ? eq(schema.contacts.email, email) : undefined,
            phoneNormalized ? eq(schema.contacts.phoneNormalized, phoneNormalized) : undefined,
          ),
        })
      : undefined;

  let contactId: string;
  let created = false;
  if (match) {
    contactId = match.id;
    const patch: Record<string, string> = {};
    const fill = { firstName, lastName, email, phone, ...fields } as Record<string, string | null>;
    for (const [k, v] of Object.entries(fill)) {
      if (v && !(match as Record<string, unknown>)[k]) patch[k] = v;
    }
    if (patch.phone) patch.phoneNormalized = phoneNormalized!;
    if (message) patch.message = message;
    if (Object.keys(patch).length) {
      await tx.update(schema.contacts).set({ ...patch, updatedAt: new Date() }).where(eq(schema.contacts.id, contactId));
    }
  } else {
    const [c] = await tx
      .insert(schema.contacts)
      .values({
        firstName,
        lastName,
        email,
        phone,
        phoneNormalized,
        ...fields,
        message,
        leadSource: fields.leadSource ?? leadSources[0] ?? null,
        source: b.source ?? "Intake",
        lifecycleStage: "lead",
        leadStatus: "Lead",
      })
      .returning();
    contactId = c!.id;
    created = true;
  }
  await linkActivitiesByPhone(tx, contactId, phoneNormalized);
  return { contactId, created, name: [firstName, lastName].filter(Boolean).join(" ") || email || phone || "New lead" };
}

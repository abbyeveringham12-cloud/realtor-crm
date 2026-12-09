import { and, eq, isNull } from "drizzle-orm";
import type { db as Db } from "@/db";
import { schema } from "@/db";

type Tx = Pick<typeof Db, "update" | "select">;

/** Attach calls/texts from this number that arrived before the contact existed (or had this number). */
export async function linkActivitiesByPhone(tx: Tx, contactId: string, phoneNormalized: string | null) {
  if (!phoneNormalized) return;
  await tx
    .update(schema.activities)
    .set({ contactId, updatedAt: new Date() })
    .where(and(eq(schema.activities.participantPhone, phoneNormalized), isNull(schema.activities.contactId)));
}

export async function findContactIdByPhone(tx: Tx, phoneNormalized: string | null) {
  if (!phoneNormalized) return null;
  const [row] = await tx
    .select({ id: schema.contacts.id })
    .from(schema.contacts)
    .where(eq(schema.contacts.phoneNormalized, phoneNormalized))
    .limit(1);
  return row?.id ?? null;
}

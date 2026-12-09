import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const { activities } = schema;

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

/**
 * When a deal lands in a Won stage, add a "Send welcome email" task for the client (once per deal),
 * due today and assigned to the deal owner.
 */
export async function addWelcomeTaskIfWon(tx: Tx, deal: { id: string; name: string; contactId: string | null; ownerId: string | null }, stageId: string, userId: string) {
  const [stage] = await tx.select({ kind: schema.stages.kind }).from(schema.stages).where(eq(schema.stages.id, stageId));
  if (stage?.kind !== "won") return;
  const [already] = await tx
    .select({ id: activities.id })
    .from(activities)
    .where(and(eq(activities.dealId, deal.id), eq(activities.type, "task"), sql`${activities.metadata}->>'source' = 'won-welcome'`))
    .limit(1);
  if (already) return;
  const now = new Date();
  await tx.insert(activities).values({
    type: "task",
    subject: `Send welcome email: ${deal.name}`,
    taskType: "email",
    priority: "high",
    dueAt: now,
    contactId: deal.contactId,
    dealId: deal.id,
    ownerId: deal.ownerId ?? userId,
    occurredAt: now,
    metadata: { source: "won-welcome", template: "Welcome Email" },
  });
}


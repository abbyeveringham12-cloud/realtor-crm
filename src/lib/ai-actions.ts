"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { currentUser } from "@/lib/session";

/** Disconnect one AI app from your CRM account (Settings > AI assistants). It has to be connected again to work. */
export async function disconnectAiApp(clientId: string) {
  const me = await currentUser();
  if (!me) throw new Error("Not signed in");
  await db
    .update(schema.oauthTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.oauthTokens.userId, me.id), eq(schema.oauthTokens.clientId, clientId), isNull(schema.oauthTokens.revokedAt)));
  revalidatePath("/settings");
}

"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { createExtensionKey } from "@/lib/extension";
import { currentUser } from "@/lib/session";

/** Settings > Gmail: make a key for the Gmail tracker extension. Any old key stops working. */
export async function newExtensionKey() {
  const me = await currentUser();
  if (!me) throw new Error("Not signed in");
  const key = await createExtensionKey(me.id);
  revalidatePath("/settings");
  return key;
}

/** Settings > Gmail: switch the extension off by removing its key. */
export async function removeExtensionKey() {
  const me = await currentUser();
  if (!me) throw new Error("Not signed in");
  await db.update(schema.users).set({ extensionKeyHash: null, updatedAt: new Date() }).where(eq(schema.users.id, me.id));
  revalidatePath("/settings");
}

"use server";

import { revalidatePath } from "next/cache";
import { runBackup } from "@/lib/backup";
import { currentUser, isAdmin } from "@/lib/session";

/** Admin > Backups: "Back up now". Saves to the signed-in admin's Drive if they allowed it, else the default admin's. */
export async function backupNow() {
  const me = await currentUser();
  if (!me || !isAdmin(me)) return { ok: false as const, error: "Only an admin can run a backup." };
  const r = await runBackup("manual", me);
  revalidatePath("/settings");
  return r;
}

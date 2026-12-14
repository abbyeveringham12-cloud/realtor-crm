"use server";

import { revalidatePath } from "next/cache";
import { hasGmailReadAccess } from "@/lib/gmail";
import { backfillGmailHistory } from "@/lib/gmail-sync";
import { currentUser } from "@/lib/session";

/** Admin > Import: one short batch of the signed-in user's Gmail history onto contacts. */
export type GmailStep =
  | { ok: true; done: boolean; cursor: string; count: number; total: number; imported: number; rateLimited: boolean }
  | { ok: false; error: string };

export async function importGmailHistory(cursor: string): Promise<GmailStep> {
  const me = await currentUser();
  if (!me) return { ok: false, error: "Sign in first." };
  if (!hasGmailReadAccess(me)) return { ok: false, error: "Connect Gmail in Admin > Gmail and allow the CRM to read your email first." };
  try {
    const r = await backfillGmailHistory(me, cursor);
    if (r.done) revalidatePath("/contacts");
    return { ok: true, done: r.done, cursor: r.cursor, count: r.count, total: r.total, imported: r.logged, rateLimited: r.rateLimited };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

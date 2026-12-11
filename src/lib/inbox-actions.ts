"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { deleteDrafts, type DraftView, getDraft, hasGmailModifyAccess, modifyThreads, trashThreads } from "@/lib/gmail-inbox";
import { syncContactGmail } from "@/lib/gmail-sync";
import { currentUser } from "@/lib/session";

type Result = { ok: true } | { ok: false; error: string };

export type InboxAction = "discard" | "archive" | "inbox" | "read" | "unread" | "star" | "unstar" | "important" | "unimportant" | "trash" | "untrash" | "spam" | "notspam";

const LABELS: Record<Exclude<InboxAction, "trash" | "untrash" | "discard">, [string[], string[]]> = {
  archive: [[], ["INBOX"]],
  inbox: [["INBOX"], []],
  read: [[], ["UNREAD"]],
  unread: [["UNREAD"], []],
  star: [["STARRED"], []],
  unstar: [[], ["STARRED"]],
  important: [["IMPORTANT"], []],
  unimportant: [[], ["IMPORTANT"]],
  spam: [["SPAM"], ["INBOX"]],
  notspam: [["INBOX"], ["SPAM"]],
};

/** Archive, delete, star or mark read/unread one or more conversations in the user's Gmail. */
export async function inboxAction(action: InboxAction, ids: string[]): Promise<Result> {
  try {
    const user = await currentUser();
    if (!user) return { ok: false, error: "Not signed in" };
    if (!hasGmailModifyAccess(user)) return { ok: false, error: "Click Reconnect Google at the top of the Inbox to allow this." };
    const clean = ids.filter((id) => /^[A-Za-z0-9_-]+$/.test(id)).slice(0, 100);
    if (!clean.length) return { ok: true };
    if (action === "discard") await deleteDrafts(user, clean);
    else if (action === "trash" || action === "untrash") await trashThreads(user, clean, action === "untrash");
    else {
      const [add, remove] = LABELS[action];
      await modifyThreads(user, clean, add, remove);
    }
    revalidatePath("/inbox", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Gmail didn't accept that" };
  }
}

/** "Add to CRM" on an email: make a contact for the sender and log their recent emails on it. */
export async function addEmailContact(email: string, name: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const user = await currentUser();
    if (!user) return { ok: false, error: "Not signed in" };
    const addr = email.trim().toLowerCase();
    if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(addr)) return { ok: false, error: "That email address doesn't look right." };
    const existing = await db.query.contacts.findFirst({ where: sql`lower(${schema.contacts.email}) = ${addr}` });
    if (existing) return { ok: true, id: existing.id };
    const parts = name.trim().replace(/["']/g, "").split(/\s+/).filter(Boolean);
    const [c] = await db
      .insert(schema.contacts)
      .values({ email: addr, firstName: parts[0] ?? null, lastName: parts.slice(1).join(" ") || null, ownerId: user.id, source: "Email" })
      .returning({ id: schema.contacts.id });
    await syncContactGmail(user, c!.id).catch(() => null);
    revalidatePath("/contacts");
    revalidatePath("/inbox", "layout");
    return { ok: true, id: c!.id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't add the contact" };
  }
}

/** Open a Gmail draft in the composer. */
export async function loadDraft(draftId: string): Promise<{ ok: true; draft: DraftView } | { ok: false; error: string }> {
  try {
    const user = await currentUser();
    if (!user) return { ok: false, error: "Not signed in" };
    if (!/^[A-Za-z0-9_-]+$/.test(draftId)) return { ok: false, error: "Draft not found" };
    return { ok: true, draft: await getDraft(user, draftId) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't open the draft" };
  }
}

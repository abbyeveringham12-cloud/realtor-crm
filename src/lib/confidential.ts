import { brand } from "@brand";
import { randomInt, timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { hashToken } from "@/lib/email-send";
import { sign } from "@/lib/crypto";
import { listQuoInboxes, sendQuoText } from "@/lib/quo-api";
import { pickDefaultInbox } from "@/lib/quo-defaults";

/** Confidential mode emails: look up by link token, passcodes by text, and the "unlocked" cookie. */

export async function confidentialByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [row] = await db.select().from(schema.confidentialEmails).where(eq(schema.confidentialEmails.tokenHash, hashToken(token)));
  return row ?? null;
}

export const isExpired = (r: { expiresAt: Date; revokedAt: Date | null }) => !!r.revokedAt || r.expiresAt.getTime() < Date.now();

export const unlockCookieName = (id: string) => `cm_${id.slice(0, 8)}`;
export const unlockCookieValue = (id: string) => sign(`confidential:${id}`, "confidential-unlock");

export function cookieUnlocks(id: string, value: string | undefined) {
  if (!value) return false;
  const want = Buffer.from(unlockCookieValue(id));
  const got = Buffer.from(value);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Last 4 digits only, for "We texted a code to ••• ••• 1234". */
export const maskedPhone = (e164: string) => `••• ••• ${e164.replace(/\D/g, "").slice(-4)}`;

/** Text a fresh 6-digit passcode (valid 10 minutes) from the Quo line. */
export async function sendPasscode(id: string) {
  const [row] = await db.select().from(schema.confidentialEmails).where(eq(schema.confidentialEmails.id, id));
  if (!row?.passcodePhone) throw new Error("No passcode is needed for this message.");
  if (row.passcodeSentAt && Date.now() - row.passcodeSentAt.getTime() < 30_000) throw new Error("A code was just sent. Wait a few seconds before asking again.");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const owner = row.ownerId ? await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, row.ownerId!) }) : null;
  const inbox = pickDefaultInbox(await listQuoInboxes(), null, owner?.quoPhoneNumberId);
  if (!inbox) throw new Error("Texting isn't set up. Please contact the sender.");
  await sendQuoText({ from: inbox.id, to: row.passcodePhone, content: `${code} is your passcode to view the confidential email from ${row.senderName} (${brand.name}). It expires in 10 minutes.` });
  await db
    .update(schema.confidentialEmails)
    .set({ passcodeHash: sign(`${id}:${code}`, "confidential-passcode"), passcodeSentAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.confidentialEmails.id, id));
}

export async function checkPasscode(id: string, code: string) {
  const [row] = await db.select().from(schema.confidentialEmails).where(eq(schema.confidentialEmails.id, id));
  if (!row?.passcodeHash || !row.passcodeSentAt) return false;
  if (Date.now() - row.passcodeSentAt.getTime() > 10 * 60_000) return false;
  const want = Buffer.from(row.passcodeHash);
  const got = Buffer.from(sign(`${id}:${code.replace(/\D/g, "")}`, "confidential-passcode"));
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Count a view (and note the first one on the email activity, so the timeline can say it was opened). */
export async function recordView(row: { id: string; activityId: string | null; firstViewedAt: Date | null }) {
  const now = new Date();
  await db
    .update(schema.confidentialEmails)
    .set({ views: sql`${schema.confidentialEmails.views} + 1`, firstViewedAt: row.firstViewedAt ?? now })
    .where(eq(schema.confidentialEmails.id, row.id));
}

import { randomUUID } from "node:crypto";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { User } from "@/db/schema";
import { openPixelUrl, trackedActivityIn, trackedLinkUrl } from "@/lib/email-tracking";
import { randomToken, sha256 } from "@/lib/oauth";

/**
 * The Gmail tracker Chrome extension (extension/ in the repo). When someone sends from Gmail itself, the
 * extension asks /api/ext/track for an open pixel and tracked links, and puts them in the email before it
 * goes. That reserves an email activity on the contact; the Gmail sync later finds the pixel in the sent
 * message and fills that same activity in (see gmail-sync), so opens and clicks land on the real email.
 */

/** Make a new key for this user (replacing any old one). Shown once; only its hash is stored. */
export async function createExtensionKey(userId: string) {
  const key = randomToken("ncrm_ext");
  await db.update(schema.users).set({ extensionKeyHash: sha256(key), updatedAt: new Date() }).where(eq(schema.users.id, userId));
  return key;
}

export async function userForExtension(req: Request): Promise<User | null> {
  const m = req.headers.get("authorization")?.match(/^Bearer\s+(ncrm_ext_\S+)$/i);
  if (!m) return null;
  const [user] = await db.select().from(schema.users).where(eq(schema.users.extensionKeyHash, sha256(m[1]!))).limit(1);
  return user ?? null;
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const emails = (v: unknown) =>
  Array.isArray(v) ? [...new Set(v.map((e) => clean(e, 320).toLowerCase()).filter((e) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e)))].slice(0, 50) : [];

/**
 * Reserve a tracked email for a message about to be sent from Gmail. Returns null when none of the
 * recipients is a contact (the sync wouldn't log it, so there's nothing to show the tracking on).
 */
export async function reserveTrackedEmail(user: User, input: Record<string, unknown>, baseUrl: string) {
  const to = emails(input.to);
  const cc = emails(input.cc);
  const bcc = emails(input.bcc);
  const own = new Set([user.email, user.gmailAddress].filter(Boolean).map((e) => e!.toLowerCase()));
  const others = [...to, ...cc, ...bcc].filter((e) => !own.has(e));
  if (!others.length) return null;
  const rows = await db
    .select({ id: schema.contacts.id, email: schema.contacts.email })
    .from(schema.contacts)
    .where(inArray(sql`lower(${schema.contacts.email})`, others));
  const byEmail = new Map(rows.map((r) => [r.email!.toLowerCase(), r.id]));
  const contactId = others.map((e) => byEmail.get(e)).find(Boolean);
  if (!contactId) return null;

  const urls = (Array.isArray(input.urls) ? input.urls : [])
    .map((u) => clean(u, 2000))
    .filter((u) => /^https?:\/\//i.test(u) && !u.startsWith(`${baseUrl}/api/t/`))
    .slice(0, 100);
  const body = clean(input.text, 20_000);
  const fields = {
    subject: clean(input.subject, 500) || "(no subject)",
    body: body || null,
    contactId,
    occurredAt: new Date(),
    metadata: { source: "gmail-extension", from: user.gmailAddress ?? user.email, to, cc, bcc, tracked: true, pending: true },
  };
  // Sent, undone in Gmail, and sent again: reuse the email reserved the first time.
  const previous = trackedActivityIn(clean(input.existing, 3000));
  const [reused] = previous
    ? await db
        .update(schema.activities)
        .set({ ...fields, updatedAt: new Date() })
        .where(and(eq(schema.activities.id, previous), eq(schema.activities.ownerId, user.id), like(schema.activities.externalId, "ext:%")))
        .returning({ id: schema.activities.id })
    : [];
  const id = reused?.id ?? randomUUID();
  if (!reused) {
    await db.insert(schema.activities).values({
      id,
      type: "email",
      direction: "OUTBOUND",
      ownerId: user.id,
      // Replaced with "gmail:<message id>" when the Gmail sync picks the sent message up.
      externalId: `ext:${id}`,
      ...fields,
    });
  }
  return {
    id,
    pixel: openPixelUrl(id, baseUrl),
    links: Object.fromEntries([...new Set(urls)].map((u) => [u, trackedLinkUrl(id, u, baseUrl)])),
  };
}

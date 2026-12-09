import { createHmac, timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { db as Db } from "@/db";
import { schema } from "@/db";
import { findContactIdByPhone } from "@/lib/contact-links";
import { normalizePhone } from "@/lib/phone";

/**
 * Quo (formerly OpenPhone) text messages -> `sms` activities.
 * Used by the live webhook (/api/webhooks/quo) and the one-time backfill (scripts/import-quo.ts).
 */

/** A Quo message as returned by the REST API (`text`) or sent in webhooks (`body`). */
export type QuoMessage = {
  id: string;
  from: string;
  to: string[];
  direction: "incoming" | "outgoing";
  text?: string | null;
  body?: string | null;
  media?: ({ url: string; type?: string } | string)[] | null;
  status?: string | null;
  createdAt: string;
  userId?: string | null;
  phoneNumberId?: string | null;
  conversationId?: string | null;
};

/**
 * Verify Quo's webhook signature header: `hmac;1;<timestamp>;<base64 signature>`.
 * The signature is HMAC-SHA256 over `<timestamp>.<raw body>`, keyed with the signing secret.
 * Quo documents the secret as base64; we also accept it used as raw text, and timestamps in
 * seconds or milliseconds, since those details have varied between API versions.
 * Rejects anything older than 10 minutes to stop replays.
 * Returns a reason string on failure (never includes secret material) for logging.
 */
export function checkQuoSignature(rawBody: string, header: string | null, secret: string, now = Date.now()) {
  if (!header) return "missing signature header";
  const [scheme, version, timestamp, signature] = header.trim().split(";");
  if (scheme !== "hmac" || !timestamp || !signature) return `unexpected header shape (scheme=${scheme}, version=${version})`;
  let ts = Number(timestamp);
  if (!Number.isFinite(ts)) return "non-numeric timestamp";
  if (ts < 1e12) ts *= 1000; // seconds -> ms
  if (Math.abs(now - ts) > 10 * 60 * 1000) return `stale timestamp (${Math.round((now - ts) / 1000)}s old)`;
  const given = Buffer.from(signature.trim(), "base64");
  const key = secret.trim();
  const keys = [Buffer.from(key, "base64"), Buffer.from(key, "utf8")];
  for (const k of keys) {
    const expected = createHmac("sha256", k).update(`${timestamp}.${rawBody}`).digest();
    if (given.length === expected.length && timingSafeEqual(given, expected)) return null;
  }
  return "signature mismatch (check QUO_WEBHOOK_SECRET matches this webhook's signing secret)";
}

/**
 * Verify a Standard Webhooks / Svix signature, which Quo uses on newer API versions.
 * Headers: webhook-id, webhook-timestamp (seconds), webhook-signature ("v1,<base64> v1,<base64>").
 * Signed content is `<id>.<timestamp>.<raw body>`, keyed with the base64 part of the `whsec_...` secret.
 * Returns a reason string on failure (never includes secret material).
 */
export function checkStandardWebhookSignature(
  rawBody: string,
  h: { id: string | null; timestamp: string | null; signature: string | null },
  secret: string,
  now = Date.now(),
) {
  if (!h.id || !h.timestamp || !h.signature) return "missing webhook-id/timestamp/signature header";
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts)) return "non-numeric timestamp";
  const tsMs = ts < 1e12 ? ts * 1000 : ts;
  if (Math.abs(now - tsMs) > 10 * 60 * 1000) return `stale timestamp (${Math.round((now - tsMs) / 1000)}s old)`;
  const key = secret.trim().replace(/^whsec_/, "");
  const content = `${h.id}.${h.timestamp}.${rawBody}`;
  const candidates = h.signature
    .trim()
    .split(/\s+/)
    .map((part) => (part.includes(",") ? part.split(",")[1] : part))
    .filter(Boolean)
    .map((sig) => Buffer.from(sig, "base64"));
  for (const k of [Buffer.from(key, "base64"), Buffer.from(key, "utf8")]) {
    const expected = createHmac("sha256", k).update(content).digest();
    if (candidates.some((given) => given.length === expected.length && timingSafeEqual(given, expected))) return null;
  }
  return "signature mismatch (check QUO_WEBHOOK_SECRET matches this webhook's signing secret)";
}

export function verifyQuoSignature(rawBody: string, header: string | null, secret: string, now = Date.now()) {
  return checkQuoSignature(rawBody, header, secret, now) === null;
}

/**
 * Normalise a webhook `data` payload into a QuoMessage. Handles both shapes Quo has used:
 * - legacy: `data.object` is the message (`from`, `to`, `body`/`text`, ...)
 * - apiVersion 2026-03-30+: `data.resource` holds the message (`id`, `text`, `direction`, ...) and
 *   `data.context` holds the parties (`senderIdentifier`, `recipientIdentifiers`, `conversationId`, ...).
 */
export function toQuoMessage(data: unknown): QuoMessage | null {
  if (!data || typeof data !== "object") return null;
  const d = data as {
    object?: QuoMessage;
    resource?: Partial<QuoMessage> & { id?: string };
    context?: {
      senderIdentifier?: string;
      recipientIdentifiers?: string[];
      conversationId?: string;
      phoneNumberId?: string;
      userId?: string;
    };
  };
  if (d.object?.id) return d.object;
  const r = d.resource;
  const c = d.context;
  if (!r?.id || !c?.senderIdentifier || !r.createdAt) return null;
  return {
    id: r.id,
    from: c.senderIdentifier,
    to: c.recipientIdentifiers ?? [],
    direction: r.direction === "outgoing" ? "outgoing" : "incoming",
    text: r.text ?? r.body ?? null,
    media: r.media ?? null,
    status: r.status ?? null,
    createdAt: r.createdAt,
    userId: c.userId ?? null,
    phoneNumberId: c.phoneNumberId ?? null,
    conversationId: c.conversationId ?? null,
  };
}

type Tx = Pick<typeof Db, "insert" | "select" | "update">;

/**
 * Insert or update one text as an `sms` activity, matched to a contact by the other party's phone number.
 * Idempotent: keyed on `quo:sms:<message id>`, so webhooks retries and backfill re-runs don't duplicate.
 * Texts from unknown numbers are kept with no contact and attach themselves when a contact with that
 * number is created (see linkActivitiesByPhone).
 */
export async function upsertQuoMessage(tx: Tx, m: QuoMessage) {
  const outbound = m.direction === "outgoing";
  const ours = outbound ? m.from : m.to[0];
  const other = outbound ? m.to.find((n) => n !== m.from) ?? m.to[0] : m.from;
  const participantPhone = normalizePhone(other);
  const contactId = await findContactIdByPhone(tx, participantPhone);
  const text = (m.text ?? m.body ?? "").trim();
  const media = (m.media ?? []).map((x) => (typeof x === "string" ? { url: x } : x));
  const metadata = {
    source: "quo",
    quoMessageId: m.id,
    conversationId: m.conversationId ?? null,
    phoneNumberId: m.phoneNumberId ?? null,
    inboxNumber: ours ?? null,
    from: m.from,
    to: m.to,
    status: m.status ?? null,
    quoUserId: m.userId ?? null,
    media,
  };
  // The teammate who uses this Quo number (Settings > Texting), when exactly one does.
  let ownerId: string | null = null;
  if (m.phoneNumberId) {
    const owners = await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.quoPhoneNumberId, m.phoneNumberId)).limit(2);
    if (owners.length === 1) ownerId = owners[0]!.id;
  }
  const values = {
    type: "sms" as const,
    contactId,
    ownerId,
    subject: null,
    body: text || (media.length ? `[${media.length} attachment${media.length > 1 ? "s" : ""}]` : null),
    direction: outbound ? "OUTBOUND" : "INBOUND",
    occurredAt: new Date(m.createdAt),
    metadata,
    externalId: `quo:sms:${m.id}`,
    participantPhone,
  };
  await tx
    .insert(schema.activities)
    .values(values)
    .onConflictDoUpdate({
      target: schema.activities.externalId,
      set: {
        body: values.body,
        metadata: values.metadata,
        participantPhone: values.participantPhone,
        // Keep a contact someone set by hand; otherwise fill it in if we can now match one.
        contactId: sql`coalesce(${schema.activities.contactId}, ${contactId})`,
        updatedAt: new Date(),
      },
    });
  return { contactId, participantPhone };
}

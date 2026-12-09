import { brand } from "@brand";
import { and, between, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { findContactIdByPhone } from "@/lib/contact-links";
import { normalizePhone } from "@/lib/phone";

/**
 * Quo (OpenPhone) calls -> `call` activities, with Quo's AI summary, next steps and transcript,
 * and a link that opens the call in the Quo web app (where the recording plays).
 * Fed by the webhook (call.* events) and by syncContactCalls when a contact is opened.
 */
const API = process.env.QUO_API_BASE || "https://api.openphone.com/v1";
const APP = "https://my.quo.com";

export type QuoCall = {
  id: string;
  direction: "incoming" | "outgoing";
  status?: string | null;
  createdAt: string;
  answeredAt?: string | null;
  completedAt?: string | null;
  duration?: number | null;
  participants?: string[];
  from?: string | null;
  to?: string | null;
  phoneNumberId?: string | null;
  conversationId?: string | null;
  userId?: string | null;
};

type Summary = { summary?: string[] | null; nextSteps?: string[] | null; status?: string | null };
type Transcript = { dialogue?: { content?: string; identifier?: string; start?: number; userId?: string | null }[] | null; status?: string | null };

async function quoGet<T>(path: string, attempt = 0): Promise<T | null> {
  const key = process.env.QUO_API_KEY;
  if (!key) throw new Error("QUO_API_KEY isn't set.");
  const res = await fetch(`${API}${path}`, { headers: { Authorization: key }, cache: "no-store" });
  if (res.status === 404) return null;
  if ((res.status === 429 || res.status >= 500) && attempt < 3) {
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    return quoGet<T>(path, attempt + 1);
  }
  if (!res.ok) throw new Error(`Quo ${res.status} on ${path.split("?")[0]}`);
  return res.json() as Promise<T>;
}

/** Opens the conversation in Quo at this call, where the recording and transcript can be played. */
export function quoCallUrl(c: Pick<QuoCall, "id" | "phoneNumberId" | "conversationId">) {
  if (c.phoneNumberId && c.conversationId) return `${APP}/inbox/${c.phoneNumberId}/c/${c.conversationId}?at=${c.id}`;
  if (c.phoneNumberId) return `${APP}/inbox/${c.phoneNumberId}`;
  return `${APP}/inbox`;
}

function fmtDuration(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return m ? `${m}m ${String(sec).padStart(2, "0")}s` : `${sec}s`;
}

/** Fetch one call plus its summary and transcript from Quo and save it on the timeline. */
export async function syncQuoCall(callId: string, known?: QuoCall) {
  const call = known ?? (await quoGet<{ data: QuoCall }>(`/calls/${encodeURIComponent(callId)}`))?.data;
  if (!call) return null;
  const [summary, transcript] = await Promise.all([
    quoGet<{ data: Summary }>(`/call-summaries/${encodeURIComponent(call.id)}`).then((r) => r?.data ?? null).catch(() => null),
    quoGet<{ data: Transcript }>(`/call-transcripts/${encodeURIComponent(call.id)}`).then((r) => r?.data ?? null).catch(() => null),
  ]);
  return saveQuoCall(call, summary, transcript);
}

/**
 * Quo's call records don't always say which conversation they belong to, and the app link needs it.
 * Look it up from a text already saved for that number and inbox, else from Quo's conversation list.
 */
async function conversationFor(phoneNumberId: string, other: string | null, at: string) {
  if (!other) return null;
  const [row] = await db
    .select({ c: sql<string>`${schema.activities.metadata}->>'conversationId'` })
    .from(schema.activities)
    .where(
      and(
        eq(schema.activities.participantPhone, other),
        sql`${schema.activities.metadata}->>'phoneNumberId' = ${phoneNumberId}`,
        sql`${schema.activities.metadata}->>'conversationId' is not null`,
      ),
    )
    .limit(1);
  if (row?.c) return row.c;
  const since = new Date(Date.parse(at) - 24 * 3600_000).toISOString();
  const qs = new URLSearchParams([["phoneNumbers[]", phoneNumberId], ["updatedAfter", since], ["maxResults", "100"]]);
  const page = await quoGet<{ data: { id: string; participants?: string[] }[] }>(`/conversations?${qs}`).catch(() => null);
  return page?.data.find((c) => (c.participants ?? []).some((p) => normalizePhone(p) === other))?.id ?? null;
}

export async function saveQuoCall(call: QuoCall, summary: Summary | null, transcript: Transcript | null) {
  const outbound = call.direction === "outgoing";
  const parties = [...(call.participants ?? []), call.from, call.to].filter((p): p is string => !!p);
  // The other party: the participant that isn't one of our Quo numbers.
  const ours = new Set([outbound ? call.from : call.to].filter(Boolean).map((p) => normalizePhone(p)));
  const other = parties.map((p) => normalizePhone(p)).find((p) => p && !ours.has(p)) ?? normalizePhone(parties[0]);
  const contactId = await findContactIdByPhone(db, other);

  if (!call.conversationId && call.phoneNumberId) call = { ...call, conversationId: await conversationFor(call.phoneNumberId, other, call.createdAt) };

  const answered = !!call.answeredAt || (call.duration ?? 0) > 0;
  const missed = !answered && call.direction === "incoming";
  const summaryLines = (summary?.summary ?? []).filter(Boolean);
  const nextSteps = (summary?.nextSteps ?? []).filter(Boolean);
  const dialogue = (transcript?.dialogue ?? []).filter((d) => d.content);
  const transcriptText = dialogue.length
    ? dialogue
        .map((d) => {
          const who = d.userId ? brand.name : d.identifier && normalizePhone(d.identifier) === other ? "Caller" : (d.identifier ?? "Speaker");
          return `${who}: ${d.content}`;
        })
        .join("\n")
        .slice(0, 60_000)
    : null;

  const body = summaryLines.length
    ? summaryLines.join("\n")
    : missed
      ? "Missed call"
      : answered
        ? `Call ${call.duration ? `(${fmtDuration(call.duration)})` : ""}`.trim()
        : "No answer";

  const metadata = {
    source: "quo",
    quoCallId: call.id,
    conversationId: call.conversationId ?? null,
    phoneNumberId: call.phoneNumberId ?? null,
    quoUrl: quoCallUrl(call),
    status: call.status ?? null,
    answered,
    durationSec: call.duration ?? null,
    summary: summaryLines,
    nextSteps,
    transcript: transcriptText,
    quoUserId: call.userId ?? null,
    outcome: missed ? "Missed" : answered ? "Connected" : "No answer",
  };
  const values = {
    type: "call" as const,
    contactId,
    subject: summaryLines.length ? "Call summary" : null,
    body,
    direction: outbound ? "OUTBOUND" : "INBOUND",
    occurredAt: new Date(call.createdAt),
    metadata,
    externalId: `quo:call:${call.id}`,
    participantPhone: other,
  };
  // Calls imported from HubSpot (logged there by the Quo integration) become this call instead of a duplicate.
  if (contactId) {
    const t = values.occurredAt.getTime();
    const [twin] = await db
      .select({ id: schema.activities.id, metadata: schema.activities.metadata })
      .from(schema.activities)
      .where(
        and(
          eq(schema.activities.type, "call"),
          eq(schema.activities.contactId, contactId),
          sql`(${schema.activities.externalId} is null or ${schema.activities.externalId} not like 'quo:%')`,
          between(schema.activities.occurredAt, new Date(t - 3 * 60_000), new Date(t + 3 * 60_000)),
        ),
      )
      .limit(1);
    const already = await db.query.activities.findFirst({ where: eq(schema.activities.externalId, values.externalId) });
    if (twin && !already) {
      await db
        .update(schema.activities)
        .set({ ...values, metadata: { ...(twin.metadata ?? {}), ...Object.fromEntries(Object.entries(metadata).filter(([, v]) => v !== null)) }, updatedAt: new Date() })
        .where(eq(schema.activities.id, twin.id));
      return { contactId };
    }
  }

  await db
    .insert(schema.activities)
    .values(values)
    .onConflictDoUpdate({
      target: schema.activities.externalId,
      set: {
        subject: values.subject,
        body: values.body,
        direction: values.direction,
        // Merge, so the Claude summary (ai) and the tasks made from it (aiTasks) survive a re-sync.
        metadata: sql`coalesce(${schema.activities.metadata}, '{}'::jsonb) || ${JSON.stringify(values.metadata)}::jsonb`,
        participantPhone: values.participantPhone,
        contactId: sql`coalesce(${schema.activities.contactId}, ${contactId})`,
        updatedAt: new Date(),
      },
    });
  return { contactId };
}

/**
 * Pull this contact's calls from every Quo inbox. Calls already saved with a finished summary
 * (or that were too short to get one) are skipped, so re-opening a contact stays fast.
 */
export async function syncContactCalls(contactId: string) {
  if (!process.env.QUO_API_KEY) return { synced: 0 };
  const contact = await db.query.contacts.findFirst({ where: eq(schema.contacts.id, contactId) });
  const phone = contact?.phoneNormalized;
  if (!phone) return { synced: 0 };

  const inboxes = (await quoGet<{ data: { id: string; number: string }[] }>("/phone-numbers"))?.data ?? [];
  const calls: QuoCall[] = [];
  for (const inbox of inboxes) {
    const qs = new URLSearchParams([["phoneNumberId", inbox.id], ["participants[]", phone], ["maxResults", "50"]]);
    const page = await quoGet<{ data: QuoCall[] }>(`/calls?${qs}`).catch(() => null);
    for (const c of page?.data ?? []) calls.push({ ...c, phoneNumberId: c.phoneNumberId ?? inbox.id });
  }
  if (!calls.length) return { synced: 0 };

  const existing = await db
    .select({ externalId: schema.activities.externalId, metadata: schema.activities.metadata })
    .from(schema.activities)
    .where(and(inArray(schema.activities.externalId, calls.map((c) => `quo:call:${c.id}`))));
  const done = new Set(
    existing
      .filter((e) => {
        const m = (e.metadata ?? {}) as { summary?: unknown[]; answered?: boolean; durationSec?: number | null };
        return (m.summary?.length ?? 0) > 0 || !m.answered || (m.durationSec ?? 0) < 60;
      })
      .map((e) => e.externalId),
  );
  // Recently finished calls may still be getting their summary; recheck those up to a day later.
  const fresh = (c: QuoCall) => Date.now() - Date.parse(c.createdAt) < 24 * 3600_000;
  let synced = 0;
  for (const c of calls) {
    if (done.has(`quo:call:${c.id}`) && !fresh(c)) continue;
    await syncQuoCall(c.id, c);
    synced++;
  }
  return { synced };
}

/** Pull the call id out of any call.* webhook payload shape Quo has used. */
export function callIdFromWebhook(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, Record<string, unknown> | undefined>;
  for (const o of [d.object, d.resource]) {
    if (!o) continue;
    for (const k of ["callId", "id"]) {
      const v = o[k];
      if (typeof v === "string" && v.startsWith("AC")) return v;
    }
  }
  const ctx = d.context as Record<string, unknown> | undefined;
  if (typeof ctx?.callId === "string") return ctx.callId;
  return null;
}

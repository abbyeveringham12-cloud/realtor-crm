import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { User } from "@/db/schema";
import { accessToken, hasGmailReadAccess } from "@/lib/gmail";
import { cleanEmailHtml, htmlToText } from "@/lib/html";

/**
 * Logs emails sent or received in Gmail itself (not through the CRM) on the matching contact's timeline.
 * - Every few minutes (cron) each connected Gmail is checked for new mail since the last check.
 * - Opening a contact or deal also pulls that contact's recent emails, so they show up right away.
 * Only mail to or from an address that belongs to a contact is saved. Emails sent from the CRM are
 * already logged with the same "gmail:<id>" key, so nothing is logged twice.
 */

type SyncUser = Pick<User, "id" | "email" | "gmailAddress" | "gmailRefreshToken" | "googleScopes">;
type Header = { name: string; value: string };
type Part = { mimeType?: string; filename?: string; body?: { data?: string; size?: number; attachmentId?: string }; parts?: Part[]; headers?: Header[] };
type GmailMessage = { id: string; threadId?: string; internalDate?: string; labelIds?: string[]; payload?: Part };

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
/** How far back the very first sync looks. */
const FIRST_SYNC_DAYS = 30;
/** Messages checked per run, so one run stays well inside the function time limit. */
const PER_RUN = 150;

async function gmailGet<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${GMAIL}${path}`, { headers: { authorization: `Bearer ${token}` } });
  const json = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Gmail error: ${json.error?.message ?? res.status}`);
  return json;
}

/** All message ids matching a Gmail search, newest first (up to `max`). */
async function listIds(token: string, q: string, max: number) {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const qs = new URLSearchParams({ q, maxResults: String(Math.min(500, max - ids.length)) });
    if (pageToken) qs.set("pageToken", pageToken);
    const page = await gmailGet<{ messages?: { id: string }[]; nextPageToken?: string }>(token, `/messages?${qs}`);
    ids.push(...(page.messages ?? []).map((m) => m.id));
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < max);
  return ids;
}

const header = (m: GmailMessage, name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

/** "Jane Doe <jane@x.com>, bob@y.com" -> ["jane@x.com", "bob@y.com"] */
export function addresses(v: string) {
  return (v.match(/[^\s<>,;"']+@[^\s<>,;"']+\.[^\s<>,;"']+/g) ?? []).map((a) => a.toLowerCase());
}

const decode = (data?: string) => (data ? Buffer.from(data, "base64url").toString("utf8") : "");

function findPart(p: Part | undefined, mime: string): string {
  if (!p) return "";
  if (p.mimeType === mime && !p.filename && p.body?.data) return decode(p.body.data);
  for (const c of p.parts ?? []) {
    const found = findPart(c, mime);
    if (found) return found;
  }
  return "";
}

function attachmentNames(p: Part | undefined, out: { name: string; size: number }[] = []) {
  if (!p) return out;
  if (p.filename && p.body?.attachmentId) out.push({ name: p.filename, size: p.body.size ?? 0 });
  for (const c of p.parts ?? []) attachmentNames(c, out);
  return out;
}

/** Drop the quoted earlier conversation from a reply, so the timeline shows just the new message. */
export function stripQuotedHtml(html: string) {
  const markers = [/<div[^>]*class="[^"]*gmail_quote/i, /<div[^>]*id="divRplyFwdMsg"/i, /<div[^>]*id="appendonsend"/i, /<blockquote[^>]*type="cite"/i];
  let cut = html.length;
  for (const re of markers) {
    const m = re.exec(html);
    if (m && m.index < cut && m.index > 0) cut = m.index;
  }
  return html.slice(0, cut);
}

export function stripQuotedText(text: string) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    // "On Tue, Nov 25, 2026 at 3:00 PM Jane <jane@x.com> wrote:" (sometimes wrapped over two lines)
    if (/^On .+wrote:\s*$/.test(l) || (/^On .+/.test(l) && /wrote:\s*$/.test(lines[i + 1] ?? ""))) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(l) || /^From: .+/.test(l) && /^(Sent|Date): /.test(lines[i + 1] ?? "")) break;
    if (/^>/.test(l)) continue;
    out.push(l);
  }
  return out.join("\n").trim();
}

/** Contacts whose email is one of `emails`, keyed by lower-case address. */
async function contactsByEmail(emails: string[]) {
  if (!emails.length) return new Map<string, string>();
  const rows = await db
    .select({ id: schema.contacts.id, email: schema.contacts.email })
    .from(schema.contacts)
    .where(inArray(sql`lower(${schema.contacts.email})`, emails));
  return new Map(rows.map((r) => [r.email!.toLowerCase(), r.id]));
}

/**
 * Check these Gmail messages and log the ones with a contact on them. Returns how many were logged.
 * Messages already logged (by the CRM or an earlier sync) are skipped without calling Gmail.
 */
async function logMessages(user: SyncUser, token: string, ids: string[]) {
  if (!ids.length) return { logged: 0, lastAt: null as Date | null };
  const known = await db
    .select({ externalId: schema.activities.externalId })
    .from(schema.activities)
    .where(inArray(schema.activities.externalId, ids.map((id) => `gmail:${id}`)));
  const done = new Set(known.map((k) => k.externalId));
  const own = new Set([user.gmailAddress, user.email].filter(Boolean).map((a) => a!.toLowerCase()));
  let logged = 0;
  let lastAt: Date | null = null;

  for (const id of ids) {
    if (done.has(`gmail:${id}`)) continue;
    const head = await gmailGet<GmailMessage>(token, `/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Date`);
    const at = new Date(Number(head.internalDate) || Date.now());
    lastAt = at;
    const labels = head.labelIds ?? [];
    if (labels.includes("DRAFT") || labels.includes("SPAM") || labels.includes("CHAT")) continue;
    const from = addresses(header(head, "From"))[0] ?? "";
    const to = addresses(header(head, "To"));
    const cc = addresses(header(head, "Cc"));
    const outbound = labels.includes("SENT") || own.has(from);
    // Who the email was with: the recipients of a sent email, or the sender of a received one
    // (then anyone else copied, for an email a teammate sent to a contact).
    const others = (outbound ? [...to, ...cc] : [from, ...to, ...cc]).filter((a) => a && !own.has(a));
    const byEmail = await contactsByEmail([...new Set(others)]);
    const contactId = others.map((a) => byEmail.get(a)).find(Boolean);
    if (!contactId) continue;

    const full = await gmailGet<GmailMessage>(token, `/messages/${id}?format=full`);
    const rawHtml = findPart(full.payload, "text/html");
    const rawText = findPart(full.payload, "text/plain");
    const bodyHtml = rawHtml ? cleanEmailHtml(stripQuotedHtml(rawHtml)) : null;
    const body = rawText ? stripQuotedText(rawText) : htmlToText(bodyHtml);
    const [row] = await db
      .insert(schema.activities)
      .values({
        type: "email",
        direction: outbound ? "OUTBOUND" : "INBOUND",
        subject: header(full, "Subject") || "(no subject)",
        body: body || null,
        bodyHtml,
        contactId,
        ownerId: user.id,
        occurredAt: at,
        externalId: `gmail:${id}`,
        metadata: {
          source: "gmail-sync",
          from: header(full, "From") || from,
          to,
          cc,
          threadId: full.threadId ?? null,
          attachments: attachmentNames(full.payload),
        },
      })
      .onConflictDoNothing()
      .returning({ id: schema.activities.id });
    if (row) logged++;
  }
  return { logged, lastAt };
}

/** Pull new mail for one user since their last sync. Oldest first, so a backlog is worked through over several runs. */
export async function syncUserGmail(user: SyncUser & Pick<User, "gmailSyncedAt">) {
  if (!hasGmailReadAccess(user)) return { logged: 0 };
  const token = await accessToken(user);
  const started = new Date();
  const since = user.gmailSyncedAt ?? new Date(Date.now() - FIRST_SYNC_DAYS * 86400_000);
  // A minute of overlap, since Gmail's "after:" is in whole seconds and mail can arrive a little late.
  const after = Math.floor(since.getTime() / 1000) - 60;
  const ids = (await listIds(token, `after:${after} -in:chats -in:drafts`, 5000)).reverse();
  const known = new Set<string | null>();
  for (let i = 0; i < ids.length; i += 500) {
    const rows = await db
      .select({ externalId: schema.activities.externalId })
      .from(schema.activities)
      .where(inArray(schema.activities.externalId, ids.slice(i, i + 500).map((id) => `gmail:${id}`)));
    rows.forEach((r) => known.add(r.externalId));
  }
  const todo = ids.filter((id) => !known.has(`gmail:${id}`));
  const { logged, lastAt } = await logMessages(user, token, todo.slice(0, PER_RUN));
  // Caught up: next run starts from now. Otherwise continue after the last message checked.
  const next = todo.length > PER_RUN && lastAt ? lastAt : started;
  await db.update(schema.users).set({ gmailSyncedAt: next }).where(eq(schema.users.id, user.id));
  return { logged };
}

/** Cron: every connected Gmail that allowed reading. */
export async function syncAllGmail() {
  const users = await db.select().from(schema.users).where(isNotNull(schema.users.gmailRefreshToken));
  let logged = 0;
  const errors: string[] = [];
  for (const u of users) {
    try {
      logged += (await syncUserGmail(u)).logged;
    } catch (e) {
      errors.push(`${u.email}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { logged, errors };
}

/** One contact's recent emails, from the signed-in user's Gmail. Used when a contact or deal is opened. */
export async function syncContactGmail(user: SyncUser, contactId: string) {
  if (!hasGmailReadAccess(user)) return { logged: 0 };
  const contact = await db.query.contacts.findFirst({ where: and(eq(schema.contacts.id, contactId), isNotNull(schema.contacts.email)) });
  const email = contact?.email?.trim().toLowerCase();
  if (!email || !/^[^\s@"{}()]+@[^\s@"{}()]+$/.test(email)) return { logged: 0 };
  const token = await accessToken(user);
  const ids = await listIds(token, `{from:${email} to:${email} cc:${email}} -in:chats -in:drafts newer_than:1y`, 50);
  return logMessages(user, token, ids);
}

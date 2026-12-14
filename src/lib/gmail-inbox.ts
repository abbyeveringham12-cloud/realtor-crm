import { inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { User } from "@/db/schema";
import { accessToken } from "@/lib/gmail";
import { addresses, stripQuotedHtml } from "@/lib/gmail-sync";
import { cleanEmailHtml } from "@/lib/html";

/**
 * The Inbox page: reads the signed-in user's Gmail live through the Gmail API (nothing is copied into
 * the database). Archive, delete, star and read/unread need the gmail.modify permission; without it
 * the inbox is read-only until the user reconnects Google.
 */

type GUser = Pick<User, "id" | "gmailRefreshToken" | "googleScopes" | "gmailAddress" | "email">;
type Header = { name: string; value: string };
type Part = { partId?: string; mimeType?: string; filename?: string; headers?: Header[]; body?: { data?: string; size?: number; attachmentId?: string }; parts?: Part[] };
type GMessage = { id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate?: string; payload?: Part };
type GThread = { id: string; messages?: GMessage[] };

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
export const GMAIL_MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify";
export const PAGE_SIZE = 50;

/** True when the last Google Connect allowed archiving, deleting, starring and marking as read. */
export const hasGmailModifyAccess = (u: Pick<User, "gmailRefreshToken" | "googleScopes">) =>
  !!u.gmailRefreshToken && (u.googleScopes ?? "").split(/\s+/).includes(GMAIL_MODIFY_SCOPE);

/** The folders in the left column, Gmail's order. */
export const FOLDERS = [
  { key: "inbox", label: "Inbox", labelId: "INBOX" },
  { key: "starred", label: "Starred", labelId: "STARRED" },
  { key: "important", label: "Important", labelId: "IMPORTANT" },
  { key: "sent", label: "Sent", labelId: "SENT" },
  { key: "drafts", label: "Drafts", labelId: "DRAFT" },
  { key: "all", label: "All Mail", labelId: null },
  { key: "spam", label: "Spam", labelId: "SPAM" },
  { key: "trash", label: "Trash", labelId: "TRASH" },
] as const;
export type FolderKey = (typeof FOLDERS)[number]["key"];

/** Gmail's inbox tabs. Primary is the default, like Gmail. */
export const CATEGORIES = [
  { key: "primary", label: "Primary", labelId: "CATEGORY_PERSONAL" },
  { key: "promotions", label: "Promotions", labelId: "CATEGORY_PROMOTIONS" },
  { key: "social", label: "Social", labelId: "CATEGORY_SOCIAL" },
  { key: "updates", label: "Updates", labelId: "CATEGORY_UPDATES" },
] as const;
export type CategoryKey = (typeof CATEGORIES)[number]["key"];
export const categoryOf = (k: string | undefined) => CATEGORIES.find((c) => c.key === k) ?? CATEGORIES[0];
export const folderOf = (k: string | undefined) => FOLDERS.find((f) => f.key === k) ?? FOLDERS[0];

async function gmail<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${GMAIL}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init?.body ? { "content-type": "application/json" } : {}) },
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (res.status === 403) throw new Error("Gmail said no. Click Reconnect Google on this page and allow everything it asks for.");
  if (!res.ok) throw new Error(`Gmail error: ${json.error?.message ?? res.status}`);
  return json;
}

const hdr = (headers: Header[] | undefined, name: string) => headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
const decode = (data?: string) => (data ? Buffer.from(data, "base64url").toString("utf8") : "");

/** "Jane Doe <jane@x.com>" -> "Jane Doe"; "jane@x.com" -> "jane". */
export function displayName(from: string) {
  const name = from.replace(/<[^>]*>/g, "").replace(/"/g, "").trim();
  if (name && !name.includes("@")) return name;
  const addr = addresses(from)[0] ?? from;
  return addr.split("@")[0] ?? addr;
}

export type ThreadRow = {
  id: string;
  /** Names on the thread, Gmail style ("Jane, me (3)"). */
  people: string;
  count: number;
  subject: string;
  snippet: string;
  date: string;
  unread: boolean;
  starred: boolean;
  important: boolean;
  attachments: boolean;
  /** Other people's addresses on the thread (for matching CRM contacts). */
  emails: string[];
  contact: { id: string; name: string } | null;
  /** Drafts folder: the Gmail draft id (the row opens in the composer instead of a conversation). */
  draftId?: string;
};

const unescape = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

function hasAttachment(p: Part | undefined): boolean {
  if (!p) return false;
  if (p.filename && p.body?.attachmentId && !/^image\//.test(p.mimeType ?? "")) return true;
  return (p.parts ?? []).some(hasAttachment);
}

/** One page of threads in a folder (or matching a Gmail search). */
export async function listThreads(user: GUser, opts: { folder: FolderKey; category?: CategoryKey; q?: string; pageToken?: string }) {
  const token = await accessToken(user);
  const folder = folderOf(opts.folder);
  if (folder.key === "drafts") return listDrafts(user, token, opts);
  const qs = new URLSearchParams({ maxResults: String(PAGE_SIZE) });
  if (folder.labelId) qs.append("labelIds", folder.labelId);
  // Inbox (not a search): only the chosen tab, so Promotions and Social don't bury client mail.
  if (folder.key === "inbox" && !opts.q) qs.append("labelIds", categoryOf(opts.category).labelId);
  if (opts.q) qs.set("q", opts.q);
  if (opts.pageToken) qs.set("pageToken", opts.pageToken);
  if (folder.key === "spam" || folder.key === "trash") qs.set("includeSpamTrash", "true");
  const page = await gmail<{ threads?: { id: string }[]; nextPageToken?: string; resultSizeEstimate?: number }>(token, `/threads?${qs}`);
  const own = new Set([user.gmailAddress, user.email].filter(Boolean).map((a) => a!.toLowerCase()));
  const meta = "format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject";
  const threads = await Promise.all((page.threads ?? []).map((t) => gmail<GThread>(token, `/threads/${t.id}?${meta}`).catch(() => null)));
  const rows: ThreadRow[] = threads.filter((t): t is GThread => !!t?.messages?.length).map((t) => {
    // In Spam/Trash show those messages; elsewhere leave out the thread's deleted ones, like Gmail.
    const all = t.messages!;
    const msgs = folder.key === "trash" || folder.key === "spam" ? all : all.filter((m) => !m.labelIds?.includes("TRASH")).length ? all.filter((m) => !m.labelIds?.includes("TRASH")) : all;
    const last = msgs[msgs.length - 1]!;
    const labels = new Set(msgs.flatMap((m) => m.labelIds ?? []));
    const names: string[] = [];
    const full: string[] = [];
    const emails = new Set<string>();
    for (const m of msgs) {
      const from = hdr(m.payload?.headers, "From");
      const addr = addresses(from)[0] ?? "";
      const n = own.has(addr) ? "me" : displayName(from).split(/\s+/)[0]!;
      if (!names.includes(n)) {
        names.push(n);
        full.push(own.has(addr) ? "me" : displayName(from));
      }
      for (const a of [...addresses(from), ...addresses(hdr(m.payload?.headers, "To"))]) if (!own.has(a)) emails.add(a);
    }
    // Sent folder: Gmail shows who it went to.
    const people = folder.key === "sent" ? `To: ${addresses(hdr(last.payload?.headers, "To")).map((a) => a.split("@")[0]).join(", ") || "(no recipient)"}` : names.length === 1 ? full[0]! : names.slice(-3).join(", ");
    return {
      id: t.id,
      people,
      count: msgs.length,
      subject: hdr(msgs[0]!.payload?.headers, "Subject") || "(no subject)",
      snippet: unescape(last.snippet ?? ""),
      date: new Date(Number(last.internalDate) || Date.now()).toISOString(),
      unread: labels.has("UNREAD"),
      starred: labels.has("STARRED"),
      important: labels.has("IMPORTANT"),
      attachments: msgs.some((m) => hasAttachment(m.payload)),
      emails: [...emails],
      contact: null,
    };
  });
  await attachContacts(rows);
  return { rows, nextPageToken: page.nextPageToken ?? null, estimate: page.resultSizeEstimate ?? rows.length };
}

/** Drafts folder: one row per Gmail draft (like Gmail), each opening in the composer. */
async function listDrafts(user: GUser, token: string, opts: { q?: string; pageToken?: string }) {
  const qs = new URLSearchParams({ maxResults: String(PAGE_SIZE) });
  if (opts.q) qs.set("q", opts.q);
  if (opts.pageToken) qs.set("pageToken", opts.pageToken);
  const page = await gmail<{ drafts?: { id: string }[]; nextPageToken?: string; resultSizeEstimate?: number }>(token, `/drafts?${qs}`);
  const own = new Set([user.gmailAddress, user.email].filter(Boolean).map((a) => a!.toLowerCase()));
  const meta = "format=metadata&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject";
  const drafts = await Promise.all((page.drafts ?? []).map((d) => gmail<{ id: string; message?: GMessage }>(token, `/drafts/${d.id}?${meta}`).catch(() => null)));
  const rows: ThreadRow[] = drafts
    .filter((d): d is { id: string; message: GMessage } => !!d?.message)
    .map((d) => {
      const m = d.message;
      const h = m.payload?.headers;
      const to = [...addresses(hdr(h, "To")), ...addresses(hdr(h, "Cc"))].filter((a) => !own.has(a));
      return {
        id: d.id,
        draftId: d.id,
        people: to.length ? to.map((a) => a.split("@")[0]).join(", ") : "(no recipients)",
        count: 1,
        subject: hdr(h, "Subject") || "(no subject)",
        snippet: unescape(m.snippet ?? ""),
        date: new Date(Number(m.internalDate) || Date.now()).toISOString(),
        unread: false,
        starred: !!m.labelIds?.includes("STARRED"),
        important: !!m.labelIds?.includes("IMPORTANT"),
        attachments: hasAttachment(m.payload),
        emails: to,
        contact: null,
      };
    });
  await attachContacts(rows);
  return { rows, nextPageToken: page.nextPageToken ?? null, estimate: page.resultSizeEstimate ?? rows.length };
}

export type DraftView = { draftId: string; to: string[]; cc: string[]; bcc: string[]; subject: string; html: string; threadId: string | null; inReplyTo: string | null };

/** One Gmail draft, ready to load into the composer. */
export async function getDraft(user: GUser, draftId: string): Promise<DraftView> {
  const token = await accessToken(user);
  const d = await gmail<{ id: string; message?: GMessage }>(token, `/drafts/${encodeURIComponent(draftId)}?format=full`);
  const m = d.message;
  const h = m?.payload?.headers;
  let html = findBody(m?.payload, "text/html");
  if (!html) html = linkify(findBody(m?.payload, "text/plain"));
  const inReplyTo = hdr(h, "In-Reply-To") || null;
  return {
    draftId: d.id,
    to: addresses(hdr(h, "To")),
    cc: addresses(hdr(h, "Cc")),
    bcc: addresses(hdr(h, "Bcc")),
    subject: hdr(h, "Subject"),
    html: cleanEmailHtml(html) ?? "",
    // A reply that was saved as a draft goes out in its conversation.
    threadId: inReplyTo ? m?.threadId ?? null : null,
    inReplyTo,
  };
}

export async function deleteDrafts(user: GUser, draftIds: string[]) {
  const token = await accessToken(user);
  await Promise.all(
    draftIds.map(async (id) => {
      const res = await fetch(`${GMAIL}/drafts/${encodeURIComponent(id)}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
      if (!res.ok && res.status !== 404) throw new Error(`Gmail couldn't discard the draft (${res.status})`);
    }),
  );
}

/** Mark rows whose people are CRM contacts, so the list can show a badge and link. */
async function attachContacts(rows: { emails: string[]; contact: { id: string; name: string } | null }[]) {
  const all = [...new Set(rows.flatMap((r) => r.emails))];
  if (!all.length) return;
  const found = await db
    .select({ id: schema.contacts.id, email: schema.contacts.email, firstName: schema.contacts.firstName, lastName: schema.contacts.lastName })
    .from(schema.contacts)
    .where(inArray(sql`lower(${schema.contacts.email})`, all));
  const by = new Map(found.map((c) => [c.email!.toLowerCase(), { id: c.id, name: [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email! }]));
  for (const r of rows) r.contact = r.emails.map((e) => by.get(e)).find(Boolean) ?? null;
}

/** Unread conversations matching a Gmail search (counted exactly up to `cap`). */
async function unreadCount(token: string, q: string, cap = 2000) {
  let n = 0;
  let pageToken: string | undefined;
  do {
    const qs = new URLSearchParams({ q, maxResults: "500" });
    if (pageToken) qs.set("pageToken", pageToken);
    const page = await gmail<{ threads?: unknown[]; nextPageToken?: string }>(token, `/threads?${qs}`);
    n += page.threads?.length ?? 0;
    pageToken = page.nextPageToken;
  } while (pageToken && n < cap);
  return n;
}

/** Unread counts for the folder list (Inbox = unread in Primary, like Gmail; Spam) and the Drafts total. */
export async function folderCounts(user: GUser) {
  const token = await accessToken(user);
  const get = (id: string) => gmail<{ threadsUnread?: number; threadsTotal?: number }>(token, `/labels/${id}`).catch(() => ({ threadsUnread: 0, threadsTotal: 0 }));
  const [inbox, spam, drafts] = await Promise.all([unreadCount(token, "in:inbox category:primary is:unread").catch(() => 0), get("SPAM"), get("DRAFT")]);
  return { inbox, spam: spam.threadsUnread ?? 0, drafts: drafts.threadsTotal ?? 0 } as Partial<Record<FolderKey, number>>;
}

export type MessageView = {
  id: string;
  from: string;
  fromName: string;
  fromEmail: string;
  to: string;
  cc: string;
  date: string;
  snippet: string;
  /** The email as sent. */
  html: string;
  /** Without the quoted earlier conversation (shown behind a ••• button, like Gmail); null when there's none. */
  trimmedHtml: string | null;
  /** Cleaned copy, quoted under a reply or forward. */
  quoteHtml: string;
  unread: boolean;
  messageIdHeader: string;
  attachments: { name: string; size: number; mimeType: string; url: string }[];
};

export type ThreadView = {
  id: string;
  subject: string;
  labels: string[];
  messages: MessageView[];
  contact: { id: string; name: string } | null;
  /** Other people on the thread, for "Add to CRM". */
  people: { name: string; email: string }[];
};

const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function findBody(p: Part | undefined, mime: string): string {
  if (!p) return "";
  if (p.mimeType === mime && !p.filename && p.body?.data) return decode(p.body.data);
  for (const c of p.parts ?? []) {
    const found = findBody(c, mime);
    if (found) return found;
  }
  return "";
}

function collectParts(p: Part | undefined, out: Part[] = []) {
  if (!p) return out;
  if (p.body?.attachmentId) out.push(p);
  for (const c of p.parts ?? []) collectParts(c, out);
  return out;
}

const linkify = (text: string) => escHtml(text).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`).replace(/\n/g, "<br>");

/** A whole conversation, ready to show: bodies cleaned, inline pictures pointed at the CRM's attachment route. */
export async function getThread(user: GUser, id: string): Promise<ThreadView> {
  const token = await accessToken(user);
  const t = await gmail<GThread>(token, `/threads/${encodeURIComponent(id)}?format=full`);
  const own = new Set([user.gmailAddress, user.email].filter(Boolean).map((a) => a!.toLowerCase()));
  const msgs = (t.messages ?? []).filter((m) => !m.labelIds?.includes("DRAFT"));
  const people = new Map<string, string>();
  const messages: MessageView[] = msgs.map((m) => {
    const h = m.payload?.headers;
    const from = hdr(h, "From");
    const parts = collectParts(m.payload);
    const att = (p: Part) => `/api/inbox/attachment?m=${m.id}&a=${encodeURIComponent(p.body!.attachmentId!)}&n=${encodeURIComponent(p.filename || "file")}&t=${encodeURIComponent(p.mimeType || "")}`;
    let html = findBody(m.payload, "text/html");
    if (!html) html = linkify(findBody(m.payload, "text/plain"));
    // Pictures inside the body are attachments referenced as cid:...
    for (const p of parts) {
      const cid = hdr(p.headers, "Content-ID").replace(/[<>]/g, "");
      if (cid) html = html.split(`cid:${cid}`).join(att(p));
    }
    const shown = new Set(parts.filter((p) => html.includes(att(p))));
    for (const [addr, name] of [...addresses(from), ...addresses(hdr(h, "To")), ...addresses(hdr(h, "Cc"))].map((a) => [a, a === addresses(from)[0] ? displayName(from) : ""] as const)) {
      if (!own.has(addr) && !people.has(addr)) people.set(addr, name);
    }
    return {
      id: m.id,
      from,
      fromName: own.has(addresses(from)[0] ?? "") ? "me" : displayName(from),
      fromEmail: addresses(from)[0] ?? "",
      to: hdr(h, "To"),
      cc: hdr(h, "Cc"),
      date: new Date(Number(m.internalDate) || Date.now()).toISOString(),
      snippet: unescape(m.snippet ?? ""),
      // Shown as sent, inside a sandboxed frame with scripts off (see EmailFrame), so newsletters keep their layout.
      html,
      trimmedHtml: trimmed(html),
      quoteHtml: cleanEmailHtml(stripQuotedHtml(html)) ?? "",
      unread: !!m.labelIds?.includes("UNREAD"),
      messageIdHeader: hdr(h, "Message-ID"),
      attachments: parts.filter((p) => p.filename && !shown.has(p)).map((p) => ({ name: p.filename!, size: p.body?.size ?? 0, mimeType: p.mimeType ?? "", url: att(p) })),
    };
  });
  const labels = [...new Set(msgs.flatMap((m) => m.labelIds ?? []))];
  const peopleList = [...people].map(([email, name]) => ({ email, name }));
  const holder = { emails: peopleList.map((p) => p.email), contact: null as { id: string; name: string } | null };
  await attachContacts([holder]);
  return { id: t.id, subject: hdr((msgs[0] ?? t.messages?.[0])?.payload?.headers, "Subject") || "(no subject)", labels, messages, contact: holder.contact, people: peopleList };
}

function trimmed(html: string) {
  const t = stripQuotedHtml(html);
  return t.length < html.length - 20 ? t : null;
}

export async function modifyThreads(user: GUser, ids: string[], add: string[], remove: string[]) {
  const token = await accessToken(user);
  await Promise.all(ids.map((id) => gmail(token, `/threads/${encodeURIComponent(id)}/modify`, { method: "POST", body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove }) })));
}

export async function trashThreads(user: GUser, ids: string[], undo = false) {
  const token = await accessToken(user);
  await Promise.all(ids.map((id) => gmail(token, `/threads/${encodeURIComponent(id)}/${undo ? "untrash" : "trash"}`, { method: "POST" })));
}

export async function getAttachment(user: GUser, messageId: string, attachmentId: string) {
  const token = await accessToken(user);
  const a = await gmail<{ data?: string }>(token, `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`);
  return Buffer.from(a.data ?? "", "base64url");
}

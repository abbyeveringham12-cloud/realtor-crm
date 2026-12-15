import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { User } from "@/db/schema";
import { decrypt } from "@/lib/crypto";

export const GMAIL_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.send",
  // Read-only access to Gmail settings, used to import the user's Gmail signature.
  "https://www.googleapis.com/auth/gmail.settings.basic",
  // Read-only access to mail, so emails sent or received in Gmail itself are logged on the contact.
  "https://www.googleapis.com/auth/gmail.readonly",
  // Inbox page: archive, delete, star and mark as read/unread.
  "https://www.googleapis.com/auth/gmail.modify",
  // Profile photo for the booking page.
  "profile",
  // Booking page: read busy times and add booked meetings (with Google Meet) to the calendar.
  "https://www.googleapis.com/auth/calendar.freebusy",
  "https://www.googleapis.com/auth/calendar.events",
  // Dashboard calendar: the list of calendars the user can see (their own, shared ones, holidays, teammates').
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  // Weekly backups: lets the CRM save (and tidy up) only the backup files it creates in Google Drive.
  "https://www.googleapis.com/auth/drive.file",
];

export const GMAIL_READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

/** True when the user's last Google Connect allowed the CRM to read mail (for logging Gmail emails). */
export const hasGmailReadAccess = (u: Pick<User, "gmailRefreshToken" | "googleScopes">) =>
  !!u.gmailRefreshToken && (u.googleScopes ?? "").split(/\s+/).includes(GMAIL_READ_SCOPE);

/** What the booking page needs (busy times + adding events). The dashboard calendar works with just these too. */
export const CALENDAR_SCOPES = ["https://www.googleapis.com/auth/calendar.freebusy", "https://www.googleapis.com/auth/calendar.events"];
export const CALENDAR_LIST_SCOPE = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";

/** True when the last Google Connect allowed reading the calendar list (all calendars, not only the main one). */
export const hasCalendarListAccess = (u: Pick<User, "gmailRefreshToken" | "googleScopes">) =>
  !!u.gmailRefreshToken && (u.googleScopes ?? "").split(/\s+/).includes(CALENDAR_LIST_SCOPE);

/** True when the user's last Google Connect granted the calendar permissions the booking page needs. */
export const hasCalendarAccess = (u: Pick<User, "gmailRefreshToken" | "googleScopes">) =>
  !!u.gmailRefreshToken && CALENDAR_SCOPES.every((s) => (u.googleScopes ?? "").split(/\s+/).includes(s));

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

/** True when the last Google Connect allowed saving backup files to Google Drive. */
export const hasDriveAccess = (u: Pick<User, "gmailRefreshToken" | "googleScopes">) =>
  !!u.gmailRefreshToken && (u.googleScopes ?? "").split(/\s+/).includes(DRIVE_SCOPE);

export type Attachment = { filename: string; contentType: string; data: Buffer };

export type OutgoingEmail = {
  from: string;
  fromName?: string | null;
  to: string[];
  cc?: string[];
  bcc?: string[];
  /** Where replies go, e.g. the visitor who filled in a website form. */
  replyTo?: string | null;
  subject: string;
  html: string;
  text: string;
  attachments?: Attachment[];
  /** Pictures shown inside the body, referenced from the HTML as src="cid:<cid>". */
  inline?: InlineImage[];
  /** Send as a reply in this Gmail thread (sequence follow-ups). */
  threadId?: string | null;
  /** Message-ID header of the email being replied to. */
  inReplyTo?: string | null;
};

export type InlineImage = { cid: string; contentType: string; data: Buffer };

/**
 * Photos pasted or inserted in the editor are data: URLs. Most mail apps don't show those, so each one
 * becomes an inline attachment referenced as cid:..., the way Gmail sends pictures in the body.
 */
export function inlineDataImages(html: string): { html: string; inline: InlineImage[] } {
  const inline: InlineImage[] = [];
  const out = html.replace(/(<img\b[^>]*?\bsrc=)(["'])data:(image\/(?:png|jpe?g|gif|webp));base64,([A-Za-z0-9+/=\s]+)\2/gi, (_m, pre: string, q: string, type: string, b64: string) => {
    const cid = `img${inline.length + 1}.${randomBytes(6).toString("hex")}@crm`;
    inline.push({ cid, contentType: type.toLowerCase(), data: Buffer.from(b64.replace(/\s+/g, ""), "base64") });
    return `${pre}${q}cid:${cid}${q}`;
  });
  return { html: out, inline };
}

/** Exchange the user's stored refresh token for a short-lived access token. */
export async function accessToken(user: Pick<User, "id" | "gmailRefreshToken">) {
  if (!user.gmailRefreshToken) throw new Error("Gmail isn't connected. Connect it in Settings first.");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.AUTH_GOOGLE_ID!,
      client_secret: process.env.AUTH_GOOGLE_SECRET!,
      refresh_token: decrypt(user.gmailRefreshToken),
      grant_type: "refresh_token",
    }),
  });
  const json = (await res.json()) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !json.access_token) {
    if (json.error === "invalid_grant") {
      // Revoked or expired: forget it so the UI asks to reconnect.
      await db.update(schema.users).set({ gmailRefreshToken: null }).where(eq(schema.users.id, user.id));
      throw new Error("Gmail access was revoked or expired. Reconnect Gmail in Settings.");
    }
    throw new Error(`Google token error: ${json.error_description ?? json.error ?? res.status}`);
  }
  return json.access_token;
}

const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
const wrap76 = (b64: string) => b64.replace(/.{1,76}/g, "$&\r\n");
const clean = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

/** Build an RFC 2822 message: multipart/mixed( multipart/related( multipart/alternative(text, html), inline pictures ), attachments... ). */
export function buildMime(m: OutgoingEmail) {
  const mixed = `mixed_${randomBytes(8).toString("hex")}`;
  const related = `rel_${randomBytes(8).toString("hex")}`;
  const alt = `alt_${randomBytes(8).toString("hex")}`;
  const from = m.fromName ? `${encodeHeader(clean(m.fromName))} <${clean(m.from)}>` : clean(m.from);
  const inline = m.inline ?? [];
  const alternative = [
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(m.text, "utf8").toString("base64")),
    `--${alt}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(m.html, "utf8").toString("base64")),
    `--${alt}--`,
  ];
  const lines = [
    `From: ${from}`,
    `To: ${m.to.map(clean).join(", ")}`,
    ...(m.cc?.length ? [`Cc: ${m.cc.map(clean).join(", ")}`] : []),
    ...(m.bcc?.length ? [`Bcc: ${m.bcc.map(clean).join(", ")}`] : []),
    ...(m.replyTo ? [`Reply-To: ${clean(m.replyTo)}`] : []),
    ...(m.inReplyTo ? [`In-Reply-To: ${clean(m.inReplyTo)}`, `References: ${clean(m.inReplyTo)}`] : []),
    `Subject: ${encodeHeader(clean(m.subject))}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    "",
    `--${mixed}`,
  ];
  if (inline.length) {
    lines.push(`Content-Type: multipart/related; boundary="${related}"`, "", `--${related}`, ...alternative);
    inline.forEach((img, i) => {
      const ext = img.contentType.split("/")[1] ?? "png";
      lines.push(
        `--${related}`,
        `Content-Type: ${img.contentType}; name="image${i + 1}.${ext}"`,
        `Content-Disposition: inline; filename="image${i + 1}.${ext}"`,
        `Content-ID: <${img.cid}>`,
        "Content-Transfer-Encoding: base64",
        "",
        wrap76(img.data.toString("base64")),
      );
    });
    lines.push(`--${related}--`);
  } else {
    lines.push(...alternative);
  }
  for (const a of m.attachments ?? []) {
    const name = encodeHeader(clean(a.filename).replace(/"/g, ""));
    lines.push(
      `--${mixed}`,
      `Content-Type: ${a.contentType || "application/octet-stream"}; name="${name}"`,
      `Content-Disposition: attachment; filename="${name}"`,
      "Content-Transfer-Encoding: base64",
      "",
      wrap76(a.data.toString("base64")),
    );
  }
  lines.push(`--${mixed}--`, "");
  return lines.join("\r\n");
}

/** Send through the user's own Gmail, so it lands in their Sent folder. */
export async function sendGmail(user: Pick<User, "id" | "gmailRefreshToken">, m: OutgoingEmail) {
  const token = await accessToken(user);
  const raw = Buffer.from(buildMime(m), "utf8").toString("base64url");
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(m.threadId ? { raw, threadId: m.threadId } : { raw }),
  });
  const json = (await res.json()) as { id?: string; threadId?: string; error?: { message?: string } };
  if (!res.ok || !json.id) throw new Error(`Gmail couldn't send: ${json.error?.message ?? res.status}`);
  return { id: json.id, threadId: json.threadId ?? null };
}

/** The Message-ID header of a sent Gmail message, so a later email can reply to it in the same thread. */
export async function gmailMessageIdHeader(user: Pick<User, "id" | "gmailRefreshToken">, id: string) {
  const token = await accessToken(user);
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Message-ID`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { payload?: { headers?: { name: string; value: string }[] } };
  return json.payload?.headers?.find((h) => h.name.toLowerCase() === "message-id")?.value ?? null;
}

/** The HTML signature set in Gmail for the connected address (or the primary one). */
export async function fetchGmailSignature(user: Pick<User, "id" | "gmailRefreshToken" | "gmailAddress">) {
  const token = await accessToken(user);
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/settings/sendAs", {
    headers: { authorization: `Bearer ${token}` },
  });
  const json = (await res.json()) as {
    sendAs?: { sendAsEmail?: string; isPrimary?: boolean; isDefault?: boolean; signature?: string }[];
    error?: { message?: string; status?: string };
  };
  if (res.status === 403) {
    throw new Error("The CRM doesn't have permission to read your Gmail signature yet. Click Reconnect above, allow it, then try again.");
  }
  if (!res.ok) throw new Error(`Gmail error: ${json.error?.message ?? res.status}`);
  const list = json.sendAs ?? [];
  const match =
    list.find((s) => s.sendAsEmail?.toLowerCase() === user.gmailAddress?.toLowerCase()) ??
    list.find((s) => s.isDefault) ??
    list.find((s) => s.isPrimary);
  return match?.signature?.trim() || null;
}

/** Where Google sends the user back after consent. Must be listed on the OAuth client. */
export function gmailRedirectUri(reqUrl: string) {
  const base = process.env.AUTH_URL?.replace(/\/api\/auth\/?$/, "") || new URL(reqUrl).origin;
  return `${base.replace(/\/$/, "")}/api/gmail/callback`;
}

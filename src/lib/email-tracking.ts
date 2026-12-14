import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Open and click tracking for emails sent from the CRM.
 * - Opens: a 1x1 image at /api/t/o/<token> appended to the email.
 * - Clicks: each http(s) link goes through /api/t/c/<token>?u=<url>&s=<sig>, which records the click and redirects.
 * Tokens and link signatures are HMACs keyed from AUTH_SECRET, so nobody can forge events or use the
 * redirect to send people to other sites. Events are stored on the email activity's metadata.
 */

function mac(data: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return createHmac("sha256", `email-tracking:${secret}`).update(data).digest("base64url").slice(0, 22);
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// "<activity id>_<mac>": no dots, because Netlify treats a path ending in ".something" as a static file
// and shows its own 404 page instead of running the route (which broke every tracked link and pixel).
export const trackingToken = (activityId: string) => `${activityId}_${mac(`id:${activityId}`)}`;

const TOKEN_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[._]([A-Za-z0-9_-]{22})/;

export function readTrackingToken(token: string): string | null {
  const m = token.match(new RegExp(`^${TOKEN_RE.source}(?:\\.gif)?$`));
  if (!m) return null;
  return safeEqual(m[2]!, mac(`id:${m[1]}`)) ? m[1]! : null;
}

export const linkSignature = (activityId: string, url: string) => mac(`link:${activityId}:${url}`);
export const checkLinkSignature = (activityId: string, url: string, sig: string) => safeEqual(sig, linkSignature(activityId, url));

const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const unescAttr = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export const trackedLinkUrl = (activityId: string, url: string, baseUrl: string) =>
  `${baseUrl.replace(/\/$/, "")}/api/t/c/${trackingToken(activityId)}?u=${encodeURIComponent(url)}&s=${linkSignature(activityId, url)}`;
export const openPixelUrl = (activityId: string, baseUrl: string) => `${baseUrl.replace(/\/$/, "")}/api/t/o/${trackingToken(activityId)}`;

/** Rewrite http(s) links to go through the click tracker and append the open pixel. */
export function addEmailTracking(html: string, activityId: string, baseUrl: string) {
  const base = baseUrl.replace(/\/$/, "");
  const tracked = html.replace(/(<a\b[^>]*?\bhref\s*=\s*)(["'])(.*?)\2/gi, (whole, pre: string, _q: string, raw: string) => {
    const url = unescAttr(raw.trim());
    if (!/^https?:\/\//i.test(url) || url.startsWith(`${base}/api/t/`)) return whole;
    return `${pre}"${escAttr(trackedLinkUrl(activityId, url, base))}"`;
  });
  const pixel = `<img src="${openPixelUrl(activityId, base)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0" />`;
  return `${tracked}${pixel}`;
}

/** The CRM email (activity id) whose open pixel is in this HTML, e.g. one sent from Gmail with the Chrome extension. */
export function trackedActivityIn(html: string | null | undefined): string | null {
  const m = html?.match(new RegExp(`/api/t/o/(${TOKEN_RE.source})`));
  return m ? readTrackingToken(m[1]!) : null;
}

/** Take the open pixel out and point tracked links back at their real address (for showing the email on the timeline). */
export function stripEmailTracking(html: string) {
  return html
    .replace(/<img\b[^>]*\/api\/t\/o\/[^>]*>/gi, "")
    .replace(/(\bhref\s*=\s*)(["'])([^"']*\/api\/t\/c\/[^"']*)\2/gi, (whole, pre: string, q: string, raw: string) => {
      try {
        const u = new URL(unescAttr(raw)).searchParams.get("u");
        return u && /^https?:\/\//i.test(u) ? `${pre}${q}${escAttr(u)}${q}` : whole;
      } catch {
        return whole;
      }
    });
}

/** Ignore loads in the first few seconds after sending (Gmail fetching its own copy, previews). */
const GRACE_MS = 10_000;

type ClickEvent = { url: string; at: string };

export async function recordEmailEvent(activityId: string, event: { kind: "open" } | { kind: "click"; url: string }) {
  const at = new Date().toISOString();
  const opened = sql`jsonb_build_object(
      'opens', coalesce((${schema.activities.metadata}->>'opens')::int, 0) + 1,
      'firstOpenedAt', coalesce(${schema.activities.metadata}->>'firstOpenedAt', ${at}::text),
      'lastOpenedAt', ${at}::text)`;
  const patch =
    event.kind === "open"
      ? opened
      : sql`jsonb_build_object(
          'clicks', (coalesce(${schema.activities.metadata}->'clicks', '[]'::jsonb) || ${JSON.stringify([{ url: event.url, at } satisfies ClickEvent])}::jsonb),
          'firstOpenedAt', coalesce(${schema.activities.metadata}->>'firstOpenedAt', ${at}::text),
          'opens', greatest(coalesce((${schema.activities.metadata}->>'opens')::int, 0), 1))`;
  await db
    .update(schema.activities)
    .set({ metadata: sql`coalesce(${schema.activities.metadata}, '{}'::jsonb) || ${patch}`, updatedAt: new Date() })
    .where(
      and(
        eq(schema.activities.id, activityId),
        eq(schema.activities.type, "email"),
        sql`${schema.activities.occurredAt} < now() - make_interval(secs => ${GRACE_MS / 1000})`,
        // Keep the click list bounded.
        event.kind === "click" ? sql`jsonb_array_length(coalesce(${schema.activities.metadata}->'clicks', '[]'::jsonb)) < 200` : undefined,
      ),
    );
}

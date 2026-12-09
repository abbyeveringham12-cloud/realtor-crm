import { eq, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { json, preflight } from "@/lib/cors";
import { sha256 } from "@/lib/oauth";

/** Token revocation (RFC 7009): an app signing out of the CRM. Always answers 200. */
export async function POST(req: Request) {
  const text = await req.text();
  const token = new URLSearchParams(text).get("token") ?? (() => {
    try {
      return (JSON.parse(text) as { token?: string }).token ?? null;
    } catch {
      return null;
    }
  })();
  if (token) {
    const h = sha256(token);
    await db
      .update(schema.oauthTokens)
      .set({ revokedAt: new Date() })
      .where(or(eq(schema.oauthTokens.accessHash, h), eq(schema.oauthTokens.refreshHash, h)));
  }
  return json({});
}

export const OPTIONS = preflight;

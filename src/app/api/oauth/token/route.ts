import { and, eq, gt, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { json, preflight } from "@/lib/cors";
import { issueTokens, sha256 } from "@/lib/oauth";

const err = (error: string, error_description: string, status = 400) => json({ error, error_description }, status);

async function params(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  const out = new URLSearchParams();
  if (type.includes("application/json")) {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    for (const [k, v] of Object.entries(b)) if (typeof v === "string") out.set(k, v);
  } else {
    for (const [k, v] of new URLSearchParams(await req.text())) out.set(k, v);
  }
  // client_secret_basic: we don't issue secrets, but take the client id from the header if that's where it is.
  const basic = req.headers.get("authorization")?.match(/^Basic\s+(\S+)$/i);
  if (basic && !out.get("client_id")) {
    const [id] = Buffer.from(basic[1]!, "base64").toString().split(":");
    if (id) out.set("client_id", decodeURIComponent(id));
  }
  return out;
}

/** Swaps a sign-in code (with its PKCE verifier) or a refresh token for new tokens. */
export async function POST(req: Request) {
  const p = await params(req);
  const grant = p.get("grant_type");
  const clientId = p.get("client_id");
  const now = new Date();

  if (grant === "authorization_code") {
    const code = p.get("code");
    const verifier = p.get("code_verifier");
    if (!code || !verifier) return err("invalid_request", "code and code_verifier are required");
    // Use the code up in the same statement that reads it, so it can only ever work once.
    const [row] = await db
      .update(schema.oauthCodes)
      .set({ usedAt: now })
      .where(and(eq(schema.oauthCodes.codeHash, sha256(code)), isNull(schema.oauthCodes.usedAt), gt(schema.oauthCodes.expiresAt, now)))
      .returning();
    if (!row) return err("invalid_grant", "The sign-in code is wrong, used or expired");
    if (clientId && clientId !== row.clientId) return err("invalid_grant", "Code was issued to another app");
    const redirectUri = p.get("redirect_uri");
    if (redirectUri && redirectUri !== row.redirectUri) return err("invalid_grant", "redirect_uri doesn't match");
    if (sha256(verifier) !== row.codeChallenge) return err("invalid_grant", "PKCE check failed");
    return json(await issueTokens(row.clientId, row.userId));
  }

  if (grant === "refresh_token") {
    const refresh = p.get("refresh_token");
    if (!refresh) return err("invalid_request", "refresh_token is required");
    // Each refresh token works once: it's swapped for a new pair.
    const [old] = await db
      .update(schema.oauthTokens)
      .set({ revokedAt: now, updatedAt: now })
      .where(and(eq(schema.oauthTokens.refreshHash, sha256(refresh)), isNull(schema.oauthTokens.revokedAt), gt(schema.oauthTokens.refreshExpiresAt, now)))
      .returning();
    if (!old) return err("invalid_grant", "Refresh token is wrong, revoked or expired");
    if (clientId && clientId !== old.clientId) return err("invalid_grant", "Token was issued to another app");
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, old.userId) });
    if (!user) return err("invalid_grant", "That person no longer has CRM access");
    return json(await issueTokens(old.clientId, old.userId));
  }

  return err("unsupported_grant_type", "Use authorization_code or refresh_token");
}

export const OPTIONS = preflight;

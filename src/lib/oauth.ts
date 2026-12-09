import { brand } from "@brand";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * The CRM's own small OAuth 2.1 server, used only by AI assistants (Claude, ChatGPT, Gemini) that
 * connect to the MCP endpoint at /api/mcp. Sign-in itself is the CRM's normal Google sign-in, so only
 * team members can approve a connection, and the assistant then acts as that member.
 */

export const ACCESS_TTL_SECONDS = 60 * 60; // 1 hour
export const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 90; // 90 days (renewed every time it's used)
export const CODE_TTL_SECONDS = 5 * 60;

export const sha256 = (s: string) => createHash("sha256").update(s).digest("base64url");
export const randomToken = (prefix: string) => `${prefix}_${randomBytes(32).toString("base64url")}`;

/** Public origin of the CRM, from the request (works on Netlify and locally). */
export function originOf(req: Request) {
  const env = process.env.URL || process.env.AUTH_URL?.replace(/\/api\/auth\/?$/, "");
  if (env) return env.replace(/\/$/, "");
  const h = req.headers;
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? new URL(req.url).host;
  const proto = h.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  return `${proto}://${host}`;
}

export const mcpUrl = (origin: string) => `${origin}/api/mcp`;

export function authServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: ["crm"],
  };
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: mcpUrl(origin),
    authorization_servers: [origin],
    scopes_supported: ["crm"],
    bearer_methods_supported: ["header"],
    resource_name: brand.appName,
  };
}

/** Redirect URIs an app may register: https anywhere, or http only back to this computer (desktop/CLI apps). */
export function validRedirectUri(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 2000) return false;
  try {
    const u = new URL(raw);
    if (u.hash) return false;
    if (u.protocol === "https:") return true;
    if (u.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
    // Native apps' private-use schemes (e.g. com.example.app:/callback), but never script-ish ones.
    return /^[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:$/.test(u.protocol);
  } catch {
    return false;
  }
}

/** Create a fresh access + refresh token pair for a user and app. */
export async function issueTokens(clientId: string, userId: string) {
  const access = randomToken("ncrm_at");
  const refresh = randomToken("ncrm_rt");
  const now = Date.now();
  await db.insert(schema.oauthTokens).values({
    clientId,
    userId,
    accessHash: sha256(access),
    refreshHash: sha256(refresh),
    accessExpiresAt: new Date(now + ACCESS_TTL_SECONDS * 1000),
    refreshExpiresAt: new Date(now + REFRESH_TTL_SECONDS * 1000),
  });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_SECONDS, refresh_token: refresh, scope: "crm" };
}

/** The CRM user behind a bearer token, or null. Removed teammates lose access at once (their user row is gone). */
export async function userForBearer(req: Request) {
  const m = req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i);
  if (!m) return null;
  const now = new Date();
  const [row] = await db
    .select({ token: schema.oauthTokens, user: schema.users, clientName: schema.oauthClients.name })
    .from(schema.oauthTokens)
    .innerJoin(schema.users, eq(schema.oauthTokens.userId, schema.users.id))
    .innerJoin(schema.oauthClients, eq(schema.oauthTokens.clientId, schema.oauthClients.id))
    .where(and(eq(schema.oauthTokens.accessHash, sha256(m[1]!)), isNull(schema.oauthTokens.revokedAt), gt(schema.oauthTokens.accessExpiresAt, now)))
    .limit(1);
  if (!row) return null;
  // Note when it was last used (at most once a minute, to keep writes down).
  if (!row.token.lastUsedAt || now.getTime() - row.token.lastUsedAt.getTime() > 60_000) {
    await db.update(schema.oauthTokens).set({ lastUsedAt: now }).where(eq(schema.oauthTokens.id, row.token.id));
  }
  return { user: row.user, clientName: row.clientName };
}

/** A friendly name for the app asking to connect, from what it registered as and where it sends people back to. */
export function appLabel(client: { name: string; redirectUris: string[] }) {
  const hosts = client.redirectUris.map((u) => {
    try {
      return new URL(u).hostname;
    } catch {
      return "";
    }
  });
  if (hosts.some((h) => h === "claude.ai" || h.endsWith(".claude.ai") || h.endsWith(".anthropic.com"))) return "Claude";
  if (hosts.some((h) => h === "chatgpt.com" || h.endsWith(".chatgpt.com") || h.endsWith(".openai.com"))) return "ChatGPT";
  if (hosts.some((h) => h.endsWith(".google.com") || h.endsWith(".googleusercontent.com"))) return "Gemini";
  return client.name;
}

import { randomBytes } from "node:crypto";
import { db, schema } from "@/db";
import { json, preflight } from "@/lib/cors";
import { validRedirectUri } from "@/lib/oauth";

/**
 * Dynamic client registration (RFC 7591): Claude, ChatGPT and Gemini register themselves here before
 * sending someone to /oauth/authorize. Registering grants nothing by itself; a team member still has to
 * sign in and approve. Apps are public clients (PKCE), so no secret is issued.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: "invalid_client_metadata", error_description: "Send JSON" }, 400);
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (!uris.length || uris.length > 10 || !uris.every(validRedirectUri)) {
    return json({ error: "invalid_redirect_uri", error_description: "redirect_uris must be https URLs (or http://localhost)" }, 400);
  }
  const name = (typeof body.client_name === "string" && body.client_name.trim().slice(0, 100)) || "AI assistant";
  const id = `ncrm_${randomBytes(16).toString("hex")}`;
  await db.insert(schema.oauthClients).values({ id, name, redirectUris: uris as string[] });
  return json(
    {
      client_id: id,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "crm",
    },
    201,
  );
}

export const OPTIONS = preflight;

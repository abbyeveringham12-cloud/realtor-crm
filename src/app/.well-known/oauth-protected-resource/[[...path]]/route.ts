import { json, preflight } from "@/lib/cors";
import { originOf, protectedResourceMetadata } from "@/lib/oauth";

/** Tells AI apps where to sign in for /api/mcp (RFC 9728). Served at the root and at /api/mcp under it. */
export async function GET(req: Request) {
  return json(protectedResourceMetadata(originOf(req)));
}

export const OPTIONS = preflight;

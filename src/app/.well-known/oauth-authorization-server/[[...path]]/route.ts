import { json, preflight } from "@/lib/cors";
import { authServerMetadata, originOf } from "@/lib/oauth";

/** OAuth server details for AI apps connecting to /api/mcp (RFC 8414). */
export async function GET(req: Request) {
  return json(authServerMetadata(originOf(req)));
}

export const OPTIONS = preflight;

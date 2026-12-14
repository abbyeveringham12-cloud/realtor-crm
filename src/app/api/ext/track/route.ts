import { json, preflight } from "@/lib/cors";
import { reserveTrackedEmail, userForExtension } from "@/lib/extension";
import { originOf } from "@/lib/oauth";

export const dynamic = "force-dynamic";

export const OPTIONS = preflight;

/** Gmail tracker extension: tracking for an email about to be sent from Gmail. See lib/extension. */
export async function POST(req: Request) {
  const user = await userForExtension(req);
  if (!user) return json({ error: "Invalid key. Make a new one in the CRM under Settings > Gmail." }, 401);
  let input: Record<string, unknown>;
  try {
    input = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Bad request" }, 400);
  }
  const tracking = await reserveTrackedEmail(user, input, originOf(req));
  return json(tracking ? { track: true, ...tracking } : { track: false });
}

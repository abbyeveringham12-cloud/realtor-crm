import { json, preflight } from "@/lib/cors";
import { reserveTrackedEmail, userForExtension } from "@/lib/extension";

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
  // The address the extension reached the CRM at. Not the URL env var: on Netlify that can be another
  // address for the site (tracked links pointing there showed Netlify's 404 page).
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;
  const proto = req.headers.get("x-forwarded-proto") ?? "https";
  const tracking = await reserveTrackedEmail(user, input, `${proto}://${host}`);
  return json(tracking ? { track: true, ...tracking } : { track: false });
}

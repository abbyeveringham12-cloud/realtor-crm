import { json, preflight } from "@/lib/cors";
import { userForExtension } from "@/lib/extension";

export const dynamic = "force-dynamic";

export const OPTIONS = preflight;

/** Gmail tracker extension: check the key (the extension's "Save" button). */
export async function GET(req: Request) {
  const user = await userForExtension(req);
  if (!user) return json({ error: "Invalid key. Make a new one in the CRM under Settings > Gmail." }, 401);
  return json({ name: user.name, email: user.gmailAddress ?? user.email });
}

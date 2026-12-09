import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

/** A teammate's profile photo (Settings > Profile). Behind CRM sign-in. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [u] = await db.select({ photo: schema.users.photoData }).from(schema.users).where(eq(schema.users.id, id)).limit(1);
  const m = u?.photo?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(m[2]!, "base64"), {
    headers: { "content-type": m[1]!, "cache-control": "private, max-age=86400" },
  });
}

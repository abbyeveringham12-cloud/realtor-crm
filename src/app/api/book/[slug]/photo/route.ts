import { bookingHost } from "@/lib/booking";

/** The host photo uploaded in Settings, for the booking page and booking emails. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const host = await bookingHost((await params).slug);
  const data = host?.settings.photoData;
  const m = data?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(m[2]!, "base64"), {
    headers: { "content-type": m[1]!, "cache-control": "public, max-age=86400" },
  });
}

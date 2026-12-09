import { readTrackingToken, recordEmailEvent } from "@/lib/email-tracking";

export const dynamic = "force-dynamic";

// 1x1 transparent GIF.
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Email open pixel. Always returns the image, even for bad tokens, so emails never show a broken image. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const id = readTrackingToken((await params).token);
  if (id) {
    try {
      await recordEmailEvent(id, { kind: "open" });
    } catch (e) {
      console.warn("[email open] failed to record", e instanceof Error ? e.message : e);
    }
  }
  return new Response(GIF, {
    headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0", Pragma: "no-cache" },
  });
}

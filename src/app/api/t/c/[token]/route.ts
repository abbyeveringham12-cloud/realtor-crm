import { NextResponse } from "next/server";
import { checkLinkSignature, readTrackingToken, recordEmailEvent } from "@/lib/email-tracking";

export const dynamic = "force-dynamic";

/** Tracked link: record the click, then send the reader on to the original URL. Only signed URLs redirect. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const sp = new URL(req.url).searchParams;
  const url = sp.get("u") ?? "";
  const sig = sp.get("s") ?? "";
  const id = readTrackingToken((await params).token);
  if (!id || !/^https?:\/\//i.test(url) || !checkLinkSignature(id, url, sig)) {
    return new NextResponse("This link is invalid or has expired.", { status: 400 });
  }
  // HEAD/prefetch from link scanners still counts here; Outlook Safe Links and similar can add false clicks.
  try {
    await recordEmailEvent(id, { kind: "click", url });
  } catch (e) {
    console.warn("[email click] failed to record", e instanceof Error ? e.message : e);
  }
  return NextResponse.redirect(url, 302);
}

import { NextResponse } from "next/server";
import { checkLinkSignature, readTrackingToken, recordEmailEvent } from "@/lib/email-tracking";

export const dynamic = "force-dynamic";

/** Tracked link: record the click, then send the reader on to the original URL. Only signed URLs redirect. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const sp = new URL(req.url).searchParams;
  const url = sp.get("u") ?? "";
  // Some mail apps double-escape "&" in links, which turns "&s=" into "&amp;s=".
  const sig = sp.get("s") ?? sp.get("amp;s") ?? "";
  const id = readTrackingToken((await params).token);
  if (!id || !/^https?:\/\//i.test(url)) {
    console.warn("[email click] bad link", { token: !!id, url: url.slice(0, 200) });
    return new NextResponse("This link is invalid or has expired.", { status: 400 });
  }
  if (!checkLinkSignature(id, url, sig)) {
    // The email is ours (valid token) but the link was changed on the way (mail app rewrote it): still send the
    // reader on, just don't count it as a click.
    console.warn("[email click] link signature mismatch", { id, url: url.slice(0, 200) });
    return NextResponse.redirect(url, 302);
  }
  // HEAD/prefetch from link scanners still counts here; Outlook Safe Links and similar can add false clicks.
  try {
    await recordEmailEvent(id, { kind: "click", url });
  } catch (e) {
    console.warn("[email click] failed to record", e instanceof Error ? e.message : e);
  }
  return NextResponse.redirect(url, 302);
}

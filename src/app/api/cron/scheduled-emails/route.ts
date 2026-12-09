import { NextResponse } from "next/server";
import { cronSecret } from "@/lib/crypto";
import { sendDueScheduledEmails } from "@/lib/email-send";

/** Sends scheduled emails that are due. Called every minute by netlify/functions/scheduled-emails.mts. */
export async function POST(req: Request) {
  if (req.headers.get("x-cron-secret") !== cronSecret()) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const r = await sendDueScheduledEmails();
  if (r.errors.length) console.warn("[scheduled emails]", r.errors.join("; "));
  return NextResponse.json({ sent: r.sent, errors: r.errors.length });
}

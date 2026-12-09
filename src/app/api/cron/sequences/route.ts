import { NextResponse } from "next/server";
import { cronSecret } from "@/lib/crypto";
import { runSequences } from "@/lib/sequences";

/** Runs sequences: auto-enroll, auto-stop, and due steps. Called every 5 minutes by netlify/functions/sequences.mts. */
export async function POST(req: Request) {
  if (req.headers.get("x-cron-secret") !== cronSecret()) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const r = await runSequences();
  if (r.errors.length) console.warn("[sequences]", r.errors.join("; "));
  return NextResponse.json({ enrolled: r.enrolled, stopped: r.stopped, ran: r.ran, errors: r.errors.length });
}

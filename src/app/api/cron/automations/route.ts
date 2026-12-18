import { NextResponse } from "next/server";
import { runPendingAutomations } from "@/lib/automations";
import { cronSecret } from "@/lib/crypto";

/** Runs Templates > Automations for stage moves made outside the CRM's own screens. Called every 5 minutes by netlify/functions/automations.mts. */
export async function POST(req: Request) {
  if (req.headers.get("x-cron-secret") !== cronSecret()) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const r = await runPendingAutomations();
  if (r.errors.length) console.warn("[automations]", r.errors.join("; "));
  return NextResponse.json({ ran: r.ran, errors: r.errors.length });
}

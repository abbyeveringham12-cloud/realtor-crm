import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { summarizePendingCalls } from "@/lib/call-insights";
import { cronSecret } from "@/lib/crypto";

/** Called every 5 minutes by netlify/functions/call-summaries.mts: Claude summarizes new Quo call transcripts. */
export async function POST(req: Request) {
  if (req.headers.get("x-cron-secret") !== cronSecret()) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const r = await summarizePendingCalls({ limit: 3, budgetMs: 18_000 });
  for (const t of r.touched ?? []) {
    if (t.contactId) revalidatePath(`/contacts/${t.contactId}`);
    if (t.dealId) revalidatePath(`/deals/${t.dealId}`);
  }
  return NextResponse.json({ summarized: r.summarized, failed: r.failed, skipped: r.skipped ?? null });
}

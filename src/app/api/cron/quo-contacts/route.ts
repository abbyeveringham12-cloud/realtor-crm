import { NextResponse } from "next/server";
import { cronSecret } from "@/lib/crypto";
import { syncContactsToQuo } from "@/lib/quo-contacts";

export const maxDuration = 26;

/** Pushes new and changed contacts to Quo. Called every 2 minutes by netlify/functions/quo-contacts.mts. */
export async function POST(req: Request) {
  if (req.headers.get("x-cron-secret") !== cronSecret()) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const r = await syncContactsToQuo();
  if (r.errors.length) console.warn("[quo contacts]", r.errors.join("; "));
  return NextResponse.json({ ...r, errors: r.errors.length, firstError: r.errors[0] });
}

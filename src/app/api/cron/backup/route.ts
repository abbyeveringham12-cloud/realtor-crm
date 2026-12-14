import { NextResponse } from "next/server";
import { cronSecret } from "@/lib/crypto";
import { runBackup } from "@/lib/backup";

export const maxDuration = 60;

/** Weekly backup to Google Drive. Called by netlify/functions/weekly-backup.mts. */
export async function POST(req: Request) {
  if (req.headers.get("x-cron-secret") !== cronSecret()) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const r = await runBackup("scheduled");
  return NextResponse.json(r, { status: r.ok ? 200 : 500 });
}

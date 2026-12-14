// Netlify scheduled function: once a week (Sunday 09:00 UTC = 2-3 AM in Calgary), back up the whole
// database to an admin's Google Drive. The shared secret is derived the same way as src/lib/crypto.ts cronSecret().
import { createHash } from "node:crypto";

export default async () => {
  const base = process.env.URL;
  const secret = process.env.AUTH_SECRET;
  if (!base || !secret) return new Response("missing URL or AUTH_SECRET", { status: 500 });
  const key = createHash("sha256").update(`cron:${secret}`).digest("hex");
  const res = await fetch(`${base}/api/cron/backup`, { method: "POST", headers: { "x-cron-secret": key } });
  console.log(`[weekly-backup] ${res.status} ${await res.text()}`);
  return new Response("ok");
};

export const config = { schedule: "0 9 * * 0" };

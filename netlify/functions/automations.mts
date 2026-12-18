// Netlify scheduled function: every 5 minutes, ask the app to run Templates > Automations for deals that
// changed stage outside the CRM's own screens (bookings, agreements, website popup, AI assistants).
// The shared secret is derived from AUTH_SECRET the same way as src/lib/crypto.ts cronSecret().
import { createHash } from "node:crypto";

export default async () => {
  const base = process.env.URL;
  const secret = process.env.AUTH_SECRET;
  if (!base || !secret) return new Response("missing URL or AUTH_SECRET", { status: 500 });
  const key = createHash("sha256").update(`cron:${secret}`).digest("hex");
  const res = await fetch(`${base}/api/cron/automations`, { method: "POST", headers: { "x-cron-secret": key } });
  console.log(`[automations] ${res.status} ${await res.text()}`);
  return new Response("ok");
};

export const config = { schedule: "*/5 * * * *" };

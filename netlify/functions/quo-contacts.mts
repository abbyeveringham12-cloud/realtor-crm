// Netlify scheduled function: every 2 minutes, ask the app to copy new and changed contacts into Quo,
// so typing a client's name in Quo finds them. The shared secret is derived from AUTH_SECRET the
// same way as src/lib/crypto.ts cronSecret().
import { createHash } from "node:crypto";

export default async () => {
  const base = process.env.URL;
  const secret = process.env.AUTH_SECRET;
  if (!base || !secret) return new Response("missing URL or AUTH_SECRET", { status: 500 });
  const key = createHash("sha256").update(`cron:${secret}`).digest("hex");
  const res = await fetch(`${base}/api/cron/quo-contacts`, { method: "POST", headers: { "x-cron-secret": key } });
  console.log(`[quo-contacts] ${res.status} ${await res.text()}`);
  return new Response("ok");
};

export const config = { schedule: "*/2 * * * *" };

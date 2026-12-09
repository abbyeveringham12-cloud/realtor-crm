import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { callIdFromWebhook, syncQuoCall } from "@/lib/quo-calls";
import { checkQuoSignature, checkStandardWebhookSignature, toQuoMessage, upsertQuoMessage } from "@/lib/quo";

/**
 * Quo webhook for text messages. In Quo: Settings > Integrations > Webhooks, point a webhook at
 *   https://<app>/api/webhooks/quo
 * with events "message.received" and "message.delivered" (texts) and "call.completed",
 * "call.summary.completed", "call.transcript.completed", "call.recording.completed" (calls), then put its signing secret in QUO_WEBHOOK_SECRET
 * (the whole value, including any "whsec_" prefix).
 */
const HANDLED = new Set(["message.received", "message.delivered"]);

export async function POST(req: Request) {
  const secret = process.env.QUO_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "QUO_WEBHOOK_SECRET not set" }, { status: 500 });

  const raw = await req.text();
  // Newer Quo API versions sign with Standard Webhooks (Svix) headers; older ones with openphone-signature.
  const h = (name: string) => req.headers.get(`webhook-${name}`) ?? req.headers.get(`svix-${name}`);
  const legacy = req.headers.get("openphone-signature") ?? req.headers.get("quo-signature");
  const problem = h("signature")
    ? checkStandardWebhookSignature(raw, { id: h("id"), timestamp: h("timestamp"), signature: h("signature") }, secret)
    : checkQuoSignature(raw, legacy, secret);
  if (problem) {
    const sigHeaders = [...req.headers.keys()].filter((k) => /sign/i.test(k));
    console.warn(`[quo webhook] rejected: ${problem}; signature-like headers: ${sigHeaders.join(", ") || "none"}`);
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }

  let event: { type?: string; data?: unknown };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  // Calls: any call event (completed, summary, transcript, recording) re-syncs that call from the API.
  if (event.type?.startsWith("call.")) {
    const callId = callIdFromWebhook(event.data);
    if (!callId) {
      console.warn(`[quo webhook] ${event.type} without a call id`);
      return NextResponse.json({ ignored: event.type });
    }
    try {
      const r = await syncQuoCall(callId);
      if (r?.contactId) revalidatePath(`/contacts/${r.contactId}`);
      return NextResponse.json({ ok: true, contactId: r?.contactId ?? null });
    } catch (e) {
      console.error("[quo webhook] call sync failed", e);
      return NextResponse.json({ error: "call sync failed" }, { status: 502 });
    }
  }

  const msg = toQuoMessage(event.data);
  if (!event.type || !HANDLED.has(event.type) || !msg) {
    console.warn(`[quo webhook] ignored ${event.type ?? "unknown"} (${msg ? "unhandled type" : "unrecognised payload"})`);
    return NextResponse.json({ ignored: event.type ?? null });
  }

  const { contactId } = await upsertQuoMessage(db, msg);
  if (contactId) revalidatePath(`/contacts/${contactId}`);
  return NextResponse.json({ ok: true, contactId });
}

import { brand } from "@brand";
import { and, count, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { clientIp, completeAgreement, emailNextInOrder, isExpired, logEvent, logNote, notifyDeclined, signerByToken } from "@/lib/agreements";
import { esc } from "@/lib/booking-emails";

export const dynamic = "force-dynamic";

const MAX_SIGNATURE_CHARS = 400_000; // base64 PNG, about 300 KB

const body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("sign"),
    name: z.string().trim().min(2, "Type your full name").max(200),
    kind: z.enum(["drawn", "typed"]),
    signature: z.string().startsWith("data:image/png;base64,").max(MAX_SIGNATURE_CHARS, "That signature image is too large"),
    consent: z.literal(true, "Please agree to sign electronically"),
  }),
  z.object({ action: z.literal("decline"), reason: z.string().trim().max(1000) }),
]);

const isPng = (dataUrl: string) => {
  try {
    const buf = Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64");
    return buf.length > 100 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  } catch {
    return false;
  }
};

/** The public signing page posts here: sign, or decline. No CRM login; the token in the link is the key. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await signerByToken(token);
  if (!row) return NextResponse.json({ error: `This signing link isn't valid. Ask ${brand.name} for a new one.` }, { status: 404 });
  const { signer, agreement: a } = row;
  if (isExpired(a)) return NextResponse.json({ error: `This signing link has expired. Ask ${brand.name} for a new one.` }, { status: 409 });
  if (a.status !== "sent")
    return NextResponse.json({ error: a.status === "voided" || a.status === "cancelled" ? `This agreement was ${a.status} by ${brand.name}.` : "This agreement is closed." }, { status: 409 });
  if (signer.signedAt || signer.declinedAt) return NextResponse.json({ error: "You've already responded to this agreement." }, { status: 409 });

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the form" }, { status: 400 });
  const ip = clientIp(req.headers);
  const ua = req.headers.get("user-agent")?.slice(0, 500) ?? null;
  const now = new Date();

  if (parsed.data.action === "decline") {
    const reason = parsed.data.reason || null;
    const [done] = await db
      .update(schema.agreementSigners)
      .set({ declinedAt: now, declineReason: reason, ip, userAgent: ua, updatedAt: now })
      .where(and(eq(schema.agreementSigners.id, signer.id), isNull(schema.agreementSigners.signedAt), isNull(schema.agreementSigners.declinedAt)))
      .returning();
    if (!done) return NextResponse.json({ error: "You've already responded to this agreement." }, { status: 409 });
    await db.update(schema.agreements).set({ status: "declined", updatedAt: now }).where(and(eq(schema.agreements.id, a.id), eq(schema.agreements.status, "sent")));
    await logEvent({ agreementId: a.id, signerId: signer.id, event: "declined", actorName: signer.name, actorEmail: signer.email, ip, userAgent: ua, detail: reason, at: now });
    await notifyDeclined(a, signer, reason);
    return NextResponse.json({ ok: true, declined: true });
  }

  const { name, kind, signature } = parsed.data;
  if (!isPng(signature)) return NextResponse.json({ error: "Please sign again." }, { status: 400 });
  const [done] = await db
    .update(schema.agreementSigners)
    .set({ signedAt: now, signatureKind: kind, signatureData: signature, signedName: name, ip, userAgent: ua, viewedAt: signer.viewedAt ?? now, updatedAt: now })
    .where(and(eq(schema.agreementSigners.id, signer.id), isNull(schema.agreementSigners.signedAt), isNull(schema.agreementSigners.declinedAt)))
    .returning();
  if (!done) return NextResponse.json({ error: "You've already signed this agreement." }, { status: 409 });
  await logEvent({
    agreementId: a.id,
    signerId: signer.id,
    event: "signed",
    actorName: name,
    actorEmail: signer.email,
    ip,
    userAgent: ua,
    detail: `${kind === "typed" ? "Typed" : "Drawn"} signature; agreed to sign electronically`,
    at: now,
  });

  const [{ left }] = await db
    .select({ left: count() })
    .from(schema.agreementSigners)
    .where(and(eq(schema.agreementSigners.agreementId, a.id), isNull(schema.agreementSigners.signedAt)));
  if (left === 0) {
    await completeAgreement(a.id);
    return NextResponse.json({ ok: true, completed: true });
  }
  await emailNextInOrder(a.id);
  await logNote(a, a.senderId, `${name} signed ${a.title}`, `<p>${esc(name)} signed <a href="/agreements/${a.id}">${esc(a.title)}</a>. Waiting on ${left} more signature${left === 1 ? "" : "s"}.</p>`);
  return NextResponse.json({ ok: true, completed: false });
}

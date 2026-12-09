import { brand } from "@brand";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { clientIp, emailOwnersToSign, logEvent } from "@/lib/agreements";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const MAX_SIGNATURE_CHARS = 400_000;

const body = z.object({
  action: z.literal("sign"),
  name: z.string().trim().min(2, "Type your full name").max(200),
  kind: z.enum(["drawn", "typed"]),
  signature: z.string().startsWith("data:image/png;base64,").max(MAX_SIGNATURE_CHARS, "That signature image is too large"),
  consent: z.literal(true, "Please agree to sign electronically"),
});

const isPng = (dataUrl: string) => {
  try {
    const buf = Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64");
    return buf.length > 100 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  } catch {
    return false;
  }
};

/** The sender signs for the company in the CRM; then every signer is emailed their own signing link. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Please sign in to the CRM again." }, { status: 401 });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Agreement not found" }, { status: 404 });
  const [a] = await db.select().from(schema.agreements).where(eq(schema.agreements.id, id));
  if (!a) return NextResponse.json({ error: "Agreement not found" }, { status: 404 });
  if (a.status !== "review") return NextResponse.json({ error: a.status === "voided" || a.status === "cancelled" ? `This agreement was ${a.status}.` : `${brand.name} has already signed this agreement.` }, { status: 409 });
  if (a.senderId && a.senderId !== user.id) return NextResponse.json({ error: `Only the person who sent this agreement can sign it for ${brand.name}.` }, { status: 403 });
  if (!user.gmailRefreshToken) return NextResponse.json({ error: "Connect Gmail in Settings first, so the signers' emails go from your address." }, { status: 400 });

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the form" }, { status: 400 });
  const { name, kind, signature } = parsed.data;
  if (!isPng(signature)) return NextResponse.json({ error: "Please sign again." }, { status: 400 });

  const ip = clientIp(req.headers);
  const ua = req.headers.get("user-agent")?.slice(0, 500) ?? null;
  const now = new Date();
  const [signed] = await db
    .update(schema.agreements)
    .set({ status: "sent", managerName: name, managerSignedAt: now, managerIp: ip, managerSignatureData: signature, managerSignatureKind: kind, updatedAt: now })
    .where(and(eq(schema.agreements.id, id), eq(schema.agreements.status, "review"), isNull(schema.agreements.managerSignedAt)))
    .returning();
  if (!signed) return NextResponse.json({ error: `${brand.name} has already signed this agreement.` }, { status: 409 });
  await logEvent({
    agreementId: id,
    event: "manager_signed",
    actorName: name,
    actorEmail: a.managerEmail ?? user.email,
    ip,
    userAgent: ua,
    detail: `Signed for ${brand.legalName} (${kind === "typed" ? "typed" : "drawn"} signature; agreed to sign electronically)`,
    at: now,
  });

  await emailOwnersToSign(user, signed, { ip, userAgent: ua });

  revalidatePath("/agreements");
  revalidatePath(`/agreements/${id}`);
  if (signed.dealId) revalidatePath(`/deals/${signed.dealId}`);
  if (signed.contactId) revalidatePath(`/contacts/${signed.contactId}`);
  return NextResponse.json({ ok: true, completed: false });
}

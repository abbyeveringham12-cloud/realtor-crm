import { buildAgreementPdf, isExpired, pdfName, signerByToken } from "@/lib/agreements";

export const dynamic = "force-dynamic";

/** The signer's copy: the signed PDF once everyone has signed, otherwise the document as it stands. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const row = await signerByToken((await params).token);
  if (!row || ["voided", "cancelled", "expired"].includes(row.agreement.status) || isExpired(row.agreement)) return new Response("Not found", { status: 404 });
  const pdf = await buildAgreementPdf(row.agreement.id);
  if (!pdf) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${pdfName(row.agreement)}"`,
      "cache-control": "private, no-store",
    },
  });
}

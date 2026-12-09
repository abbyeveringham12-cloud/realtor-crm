import { z } from "zod";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { buildAgreementPdf, pdfName } from "@/lib/agreements";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** CRM users: the signed PDF (with certificate) once complete, or a preview of where it stands. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response("Not signed in", { status: 401 });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });
  const [a] = await db.select({ title: schema.agreements.title, reference: schema.agreements.reference }).from(schema.agreements).where(eq(schema.agreements.id, id));
  const pdf = a ? await buildAgreementPdf(id) : null;
  if (!a || !pdf) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.has("download");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${download ? "attachment" : "inline"}; filename="${pdfName(a)}"`,
      "cache-control": "private, no-store",
    },
  });
}

import { brand, terms } from "@brand";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { RichHtml } from "@/components/rich-text";
import { SignAgreement } from "@/components/sign-agreement";
import { loadAgreement } from "@/lib/agreements";
import { mt } from "@/lib/agreement-pdf";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** The sender reviews the agreement and signs it for the company, before the other signers are emailed. */
export default async function ManagerSignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [loaded, user] = await Promise.all([loadAgreement(id), currentUser()]);
  if (!loaded || !user) notFound();
  const { agreement: a, signers, sender } = loaded;
  const isSender = !a.senderId || a.senderId === user.id;
  const state = a.status === "review" ? "open" : a.managerSignedAt ? "signed" : "closed";

  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Dancing+Script:wght@600&display=swap" precedence="default" />
      <Link href={`/agreements/${a.id}`} className="text-sm text-brand-700 hover:underline">← Back to the agreement</Link>
      <div className="my-4 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-700">
        <p className="font-semibold">Review the agreement below, then sign for {brand.name} at the bottom.</p>
        <p className="mt-1 text-slate-600">
          Reference {a.reference}. As soon as you sign, {signers.map((s) => s.name).join(" and ")} {signers.length === 1 ? "gets" : "each get"} their own signing link by email.
        </p>
        <a href={`/api/agreements/${a.id}/pdf`} target="_blank" rel="noreferrer" className="mt-2 inline-block font-semibold text-brand-600 underline">Open as PDF</a>
      </div>
      <article className="card p-6 sm:p-10">
        <RichHtml html={a.bodyHtml} className="agreement-doc" />
        <div className="mt-8 grid gap-4 border-t border-slate-200 pt-6 text-sm sm:grid-cols-2">
          {signers.map((s) => (
            <div key={s.id}>
              <p className="text-xs font-bold uppercase tracking-wide text-brand-600">{terms.signerRole}</p>
              <p className="font-medium">{s.name}</p>
              <p className="text-xs text-slate-500">{s.email} · {s.signedAt ? `Signed ${mt(s.signedAt)}` : "Signs after you"}</p>
            </div>
          ))}
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-brand-600">{terms.companyRole} · {brand.legalName}</p>
            <p className="font-medium">{a.managerName ?? user.name}</p>
            <p className="text-xs text-slate-500">{a.managerSignedAt ? `Signed ${mt(a.managerSignedAt)}` : "Your signature goes here"}</p>
          </div>
        </div>
      </article>
      {isSender || state !== "open" ? (
        <SignAgreement token="" signerName={a.managerName ?? user.name} signerEmail={a.managerEmail ?? user.email} state={state} completed={false} manager={{ agreementId: a.id }} />
      ) : (
        <div className="card mt-6 p-6 text-center text-sm text-slate-600">Only {sender?.name ?? "the person who sent it"} can sign this one for {brand.name}.</div>
      )}
    </div>
  );
}

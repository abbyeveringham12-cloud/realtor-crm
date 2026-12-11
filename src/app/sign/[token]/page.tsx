import { orCallUs, questionsLine } from "@/lib/brand-text";
import { brand, terms } from "@brand";
import { BrandMark } from "@/components/brand-mark";
import type { Metadata } from "next";
import { and, asc, eq, isNull } from "drizzle-orm";
import { headers } from "next/headers";
import { after } from "next/server";
import { db, schema } from "@/db";
import { RichHtml } from "@/components/rich-text";
import { SignAgreement } from "@/components/sign-agreement";
import { clientIp, isExpired, logEvent, notifyOpened, signerByToken } from "@/lib/agreements";
import { mt } from "@/lib/agreement-pdf";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `Review and sign | ${brand.name}`, robots: { index: false, follow: false } };

/** Public signing page. The random token in the link identifies the signer; no CRM login. */
export default async function SignPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await signerByToken(token);
  if (!row) return <Shell><Notice title="This link isn't valid" text={`It may have been replaced by a newer email. Please use the latest email from ${brand.name}${orCallUs}.`} /></Shell>;
  const { signer, agreement: a } = row;

  // First time the signer opens it: record when and from where.
  if (!signer.viewedAt && a.status === "sent" && !isExpired(a)) {
    const h = await headers();
    const now = new Date();
    const [first] = await db
      .update(schema.agreementSigners)
      .set({ viewedAt: now, updatedAt: now })
      .where(and(eq(schema.agreementSigners.id, signer.id), isNull(schema.agreementSigners.viewedAt)))
      .returning({ id: schema.agreementSigners.id });
    if (first) {
      const ip = clientIp(h);
      await logEvent({ agreementId: a.id, signerId: signer.id, event: "viewed", actorName: signer.name, actorEmail: signer.email, ip, userAgent: h.get("user-agent")?.slice(0, 500), at: now });
      // Email the sender after the page is sent, so the signer isn't kept waiting.
      after(() => notifyOpened(a.id, signer.id, ip));
    }
  }

  if (a.status === "voided") return <Shell><Notice title="This agreement was voided" text={`${brand.name} voided this version of the agreement, so it can no longer be signed. If a corrected version is coming, it will arrive in a new email. ${questionsLine}`} /></Shell>;
  if (a.status === "cancelled") return <Shell><Notice title="This agreement was cancelled" text={`${brand.name} cancelled this agreement, so it can no longer be signed. If you think this is a mistake, reply to the email${orCallUs}.`} /></Shell>;
  if (isExpired(a)) return <Shell><Notice title="This signing link has expired" text={`The time to sign this agreement has passed. Reply to the email${orCallUs} and we'll send you a new one.`} /></Shell>;

  const others = await db
    .select({ id: schema.agreementSigners.id, name: schema.agreementSigners.name, partyName: schema.agreementSigners.partyName, signedAt: schema.agreementSigners.signedAt, declinedAt: schema.agreementSigners.declinedAt })
    .from(schema.agreementSigners)
    .where(eq(schema.agreementSigners.agreementId, a.id))
    .orderBy(asc(schema.agreementSigners.position));

  return (
    <Shell>
      <div className="mx-auto max-w-3xl px-4 py-6">
        <div className="mb-4 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-700">
          <p className="font-semibold">Hi {signer.name.split(/\s+/)[0]}, please review the agreement below and sign at the bottom.</p>
          <p className="mt-1 text-slate-600">Reference {a.reference}. {questionsLine}</p>
          <a href={`/api/sign/${token}/pdf`} target="_blank" rel="noreferrer" className="mt-2 inline-block font-semibold text-brand-600 underline">Open as PDF</a>
        </div>
        <article className="card p-6 sm:p-10">
          <RichHtml html={a.bodyHtml} className="agreement-doc" />
          <div className="mt-8 grid gap-4 border-t border-slate-200 pt-6 text-sm sm:grid-cols-2">
            {others.map((o) => (
              <div key={o.id}>
                <p className="text-xs font-bold uppercase tracking-wide text-brand-600">{terms.signerRole}</p>
                {o.partyName && <p className="font-semibold">{o.partyName}</p>}
                <p className="font-medium">{o.partyName ? `Per: ${o.name}, Authorized Signatory` : o.name}</p>
                <p className="text-xs text-slate-500">{o.signedAt ? `Signed ${mt(o.signedAt)}` : o.declinedAt ? "Declined" : o.id === signer.id ? "Your signature goes here" : "Waiting to sign"}</p>
              </div>
            ))}
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-brand-600">{terms.companyRole} · {brand.legalName}</p>
              <p className="font-medium">{a.managerName ?? "Authorized Agent"}</p>
              <p className="text-xs text-slate-500">{a.managerSignedAt ? `Signed ${mt(a.managerSignedAt)}` : "Signs after you"}</p>
            </div>
          </div>
        </article>
        <SignAgreement
          token={token}
          signerName={signer.name}
          signerEmail={signer.email}
          state={signer.signedAt ? "signed" : signer.declinedAt ? "declined" : a.status === "sent" ? "open" : a.status === "completed" ? "signed" : "closed"}
          completed={a.status === "completed"}
        />
      </div>
    </Shell>
  );
}

/** Covers the CRM's menu bar in case a signed-in teammate opens a signing link. */
function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-50">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Dancing+Script:wght@600&display=swap" precedence="default" />
      <header className="bg-nav">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-4">
          <span className="font-bold text-white"><BrandMark imgClass="size-8" /></span>
          <span className="ml-auto rounded-full bg-white/10 px-3 py-1 text-xs text-brand-sky">Secure e-signature</span>
        </div>
        <div className="h-1 bg-brand-pink" />
      </header>
      {children}
    </div>
  );
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <div className="card p-8 text-center">
        <h1 className="text-lg font-semibold text-brand-700">{title}</h1>
        <p className="mt-2 text-sm text-slate-600">{text}</p>
      </div>
    </div>
  );
}

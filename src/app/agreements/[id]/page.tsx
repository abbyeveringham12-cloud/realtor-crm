import { brand, terms } from "@brand";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { RichHtml } from "@/components/rich-text";
import { AgreementActions, CorrectSignerButton, ResendButton } from "@/components/agreement-controls";
import { currentTurn, EVENT_LABEL, isExpired, loadAgreement, STATUS_LABEL, STATUS_STYLE } from "@/lib/agreements";
import { mt } from "@/lib/agreement-pdf";
import { fullName } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AgreementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> }) {
  const { id } = await params;
  const { sent } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const loaded = await loadAgreement(id);
  if (!loaded) notFound();
  const { agreement: a, signers, events, sender } = loaded;
  if (a.status === "draft") redirect(`/agreements/new?draft=${a.id}`);
  const [deal] = a.dealId ? await db.select({ id: schema.deals.id, name: schema.deals.name }).from(schema.deals).where(eq(schema.deals.id, a.dealId)) : [];
  const [contact] = a.contactId ? await db.select().from(schema.contacts).where(eq(schema.contacts.id, a.contactId)) : [];
  const signedCount = signers.filter((s) => s.signedAt).length;
  const open = (a.status === "sent" && !isExpired(a)) || a.status === "review";
  const waiting = signers.filter((s) => !s.signedAt && !s.declinedAt);
  const waitingNames = (a.signingOrder ? currentTurn(signers) : waiting).map((s) => s.name);
  const closedLabel = a.status === "cancelled" ? "Cancelled" : "Voided";

  return (
    <div className="mx-auto grid max-w-[1300px] gap-4 p-4 lg:grid-cols-[340px_minmax(0,1fr)]">
      <aside className="space-y-4">
        <Link href="/agreements" className="text-sm text-brand-700 hover:underline">← Agreements</Link>
        {a.status === "review" ? (
          <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
            <p className="font-semibold">{sent ? "Sent to you first." : "Waiting for you to sign."}</p>
            <p className="mt-1">We emailed you a link to review and sign for {brand.name}. The {terms.customers} get their signing links as soon as you sign.</p>
            <Link href={`/agreements/${a.id}/sign`} className="btn-primary mt-2 inline-block rounded-full px-4">Review and sign</Link>
          </div>
        ) : (
          sent && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Sent. Each signer has their own link by email. You&apos;ll see it here as they open and sign.</p>
        )}
        <div className="card space-y-2 p-4">
          <h1 className="text-lg font-semibold">{a.title}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[a.status] ?? ""}`}>{STATUS_LABEL[a.status] ?? a.status}</span>
            {a.status === "sent" && <span className="text-slate-500">{signedCount} of {signers.length} signed</span>}
          </p>
          <dl className="space-y-1 text-sm">
            <Row label="Reference" value={a.reference} />
            {deal && <Row label="Deal" value={<Link href={`/deals/${deal.id}`} className="text-brand-700 hover:underline">{deal.name}</Link>} />}
            {contact && <Row label="Contact" value={<Link href={`/contacts/${contact.id}`} className="text-brand-700 hover:underline">{fullName(contact)}</Link>} />}
            <Row label="Sent by" value={sender?.name ?? a.managerName ?? "—"} />
            <Row label="Sent" value={mt(a.sentAt)} />
            {a.completedAt && <Row label="Completed" value={mt(a.completedAt)} />}
            {a.voidedAt && <Row label={closedLabel} value={`${mt(a.voidedAt)}${a.voidReason ? ` · ${a.voidReason}` : ""}`} />}
            {a.signingOrder && <Row label="Signing order" value="One owner after another" />}
            {a.reminderDays && <Row label="Reminders" value={`Every ${a.reminderDays} day${a.reminderDays === 1 ? "" : "s"}`} />}
            {(a.expiresAt || a.expireDays) && <Row label={isExpired(a) ? "Expired" : "Expires"} value={a.expiresAt ? mt(a.expiresAt) : `${a.expireDays} days after the owners are emailed`} />}
            {!!a.ccRecipients?.length && <Row label="Receives a copy" value={a.ccRecipients.map((r) => r.name || r.email).join(", ")} />}
          </dl>
          <div className="flex flex-col gap-2 pt-2">
            <a href={`/api/agreements/${a.id}/pdf`} target="_blank" rel="noreferrer" className="btn-primary rounded-full text-center">
              {a.status === "completed" ? "Open signed PDF" : "Preview PDF"}
            </a>
            {a.status === "completed" && <a href={`/api/agreements/${a.id}/pdf?download=1`} className="btn-secondary rounded-full text-center">Download PDF</a>}
            {open && <AgreementActions agreementId={a.id} status={a.status} waitingNames={waitingNames} />}
          </div>
        </div>

        <div className="card p-4">
          <h2 className="mb-2 text-sm font-semibold">Signers</h2>
          <ul className="space-y-3 text-sm">
            {signers.map((s) => (
              <li key={s.id} className="border-l-2 border-brand-200 pl-3">
                <p className="font-medium">{a.signingOrder && <span className="mr-1 rounded-full bg-brand-50 px-1.5 text-xs text-brand-700">{s.routingOrder}</span>}{s.partyName ? <>{s.partyName} <span className="font-normal text-slate-500">· per {s.signedName || s.name}</span></> : s.signedName || s.name}</p>
                <p className="text-xs text-slate-500">{s.email}</p>
                <p className="text-xs">
                  {s.signedAt ? (
                    <span className="text-emerald-700">Signed {mt(s.signedAt)}{s.ip ? ` · IP ${s.ip}` : ""}</span>
                  ) : s.declinedAt ? (
                    <span className="text-rose-700">Declined {mt(s.declinedAt)}{s.declineReason ? `: “${s.declineReason}”` : ""}</span>
                  ) : s.viewedAt ? (
                    <span className="text-amber-700">Opened {mt(s.viewedAt)}, not signed yet</span>
                  ) : a.status === "review" ? (
                    <span className="text-slate-500">Gets their link after you sign</span>
                  ) : a.status === "sent" && !s.emailedAt ? (
                    <span className="text-slate-500">Gets their link after the signer before them signs</span>
                  ) : (
                    <span className="text-slate-500">Not opened yet</span>
                  )}
                </p>
                {s.signatureData && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.signatureData} alt={`Signature of ${s.signedName || s.name}`} className="mt-1 h-12 max-w-full rounded border border-slate-100 bg-white object-contain" />
                )}
                {open && !s.signedAt && !s.declinedAt && (
                  <span className="flex flex-wrap items-center gap-3">
                    {a.status === "sent" && s.emailedAt && <ResendButton signerId={s.id} />}
                    <CorrectSignerButton signerId={s.id} name={s.name} email={s.email} partyName={s.partyName} />
                  </span>
                )}
              </li>
            ))}
            <li className="border-l-2 border-brand-200 pl-3">
              <p className="font-medium">{brand.legalName}{a.managerName ? ` · ${a.managerName}` : ""}</p>
              <p className="text-xs">
                {a.managerSignedAt ? (
                  <span className="text-emerald-700">Signed {mt(a.managerSignedAt)}{a.managerIp ? ` · IP ${a.managerIp}` : ""}</span>
                ) : a.status === "review" ? (
                  <Link href={`/agreements/${a.id}/sign`} className="font-medium text-brand-700 hover:underline">Review and sign</Link>
                ) : (
                  <span className="text-slate-500">Not signed</span>
                )}
              </p>
              {a.managerSignatureData && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.managerSignatureData} alt={`Signature of ${a.managerName ?? brand.name}`} className="mt-1 h-12 max-w-full rounded border border-slate-100 bg-white object-contain" />
              )}
            </li>
          </ul>
        </div>

        <div className="card p-4">
          <h2 className="mb-2 text-sm font-semibold">Audit trail</h2>
          <ol className="space-y-2 text-xs">
            {events.map((e) => (
              <li key={e.id}>
                <p className="font-medium text-slate-800">{EVENT_LABEL[e.event] ?? e.event}{e.actorName ? ` · ${e.actorName}` : ""}</p>
                <p className="text-slate-500">
                  {mt(e.at)}
                  {e.ip ? ` · IP ${e.ip}` : ""}
                  {e.detail ? ` · ${e.detail}` : ""}
                </p>
              </li>
            ))}
          </ol>
          <p className="mt-3 break-all text-[11px] text-slate-400">Document SHA-256: {a.contentHash}</p>
          {a.signedPdfHash && <p className="mt-1 break-all text-[11px] text-slate-400">Signed PDF SHA-256: {a.signedPdfHash}</p>}
        </div>
      </aside>
      <section className="min-w-0">
        <article className="card p-6 sm:px-12 sm:py-10">
          <RichHtml html={a.bodyHtml} className="agreement-doc" />
        </article>
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}

import { APP_TIME_ZONE } from "@/lib/format";
import { brand } from "@brand";
import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { AgreementComposer } from "@/components/agreement-composer";
import { listAgreementTemplates } from "@/lib/agreements";
import { fullName } from "@/lib/format";
import { getContact, getDeal } from "@/lib/queries";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const uuid = (v?: string) => (v && z.uuid().safeParse(v).success ? v : undefined);

/** Prepare an agreement for a deal (or contact): pick a template, fill the fields, edit, and send. */
export default async function NewAgreementPage({ searchParams }: { searchParams: Promise<{ deal?: string; contact?: string; template?: string; draft?: string }> }) {
  const sp = await searchParams;
  // A saved draft: reopen it with everything as it was saved.
  const draftId = uuid(sp.draft);
  const [draft] = draftId ? await db.select().from(schema.agreements).where(eq(schema.agreements.id, draftId)) : [];
  if (draft && draft.status !== "draft") redirect(`/agreements/${draft.id}`);
  const draftSigners = draft
    ? await db.select({ name: schema.agreementSigners.name, email: schema.agreementSigners.email, order: schema.agreementSigners.routingOrder, partyName: schema.agreementSigners.partyName }).from(schema.agreementSigners).where(eq(schema.agreementSigners.agreementId, draft.id)).orderBy(asc(schema.agreementSigners.position))
    : [];
  let dealId = draft ? (draft.dealId ?? undefined) : uuid(sp.deal);
  let contactId = draft ? (draft.contactId ?? undefined) : uuid(sp.contact);
  const dealRow = dealId ? await getDeal(dealId) : null;
  if (dealRow) contactId = dealRow.deal.contactId ?? contactId;
  else dealId = undefined;
  if (!dealId && contactId) {
    const [latest] = await db.select({ id: schema.deals.id }).from(schema.deals).where(eq(schema.deals.contactId, contactId)).orderBy(desc(schema.deals.updatedAt)).limit(1);
    dealId = latest?.id;
  }
  const deal = dealRow?.deal ?? (dealId ? (await getDeal(dealId))?.deal : null) ?? null;
  const contact = contactId ? ((await getContact(contactId))?.contact ?? null) : null;

  if (!deal && !contact) {
    const recent = await db.select({ id: schema.deals.id, name: schema.deals.name }).from(schema.deals).orderBy(desc(schema.deals.updatedAt)).limit(300);
    return (
      <div className="mx-auto max-w-lg p-4">
        <Link href="/agreements" className="text-sm text-brand-700 hover:underline">← Agreements</Link>
        <form className="card mt-3 space-y-3 p-5">
          <h1 className="text-lg font-semibold">Send an agreement</h1>
          <label className="block text-sm">
            Which deal is it for?
            <select name="deal" required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
              <option value="">Choose a deal…</option>
              {recent.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          {uuid(sp.template) && <input type="hidden" name="template" value={sp.template} />}
          <button className="btn-primary w-full rounded-full">Continue</button>
          <p className="text-xs text-slate-500">You can also click Send agreement on any deal or contact.</p>
        </form>
      </div>
    );
  }

  const [templates, user] = await Promise.all([listAgreementTemplates(), currentUser()]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, month: "long", day: "numeric", year: "numeric" }).format(new Date());
  const ownerAddress = [contact?.address, contact?.city].filter(Boolean).join(", ");
  return (
    <AgreementComposer
      templates={templates.map((t) => ({ id: t.id, name: t.name, body: t.body }))}
      initialTemplateId={draft ? (templates.some((t) => t.id === draft.templateId) ? draft.templateId : (templates[0]?.id ?? null)) : (uuid(sp.template) ?? templates[0]?.id ?? null)}
      dealId={deal?.id ?? null}
      dealName={deal?.name ?? null}
      contactId={contact?.id ?? null}
      contactName={contact ? fullName(contact) : null}
      senderName={user?.name ?? brand.name}
      gmailConnected={!!user?.gmailRefreshToken}
      initialRecipients={
        draft
          ? [
              ...draftSigners.map((s, i) => ({ name: s.name, email: s.email, partyName: s.partyName ?? "", company: !!s.partyName, role: "sign" as const, order: draft.signingOrder ? s.order : i + 1 })),
              ...(draft.ccRecipients ?? []).map((r) => ({ ...r, role: "copy" as const, order: 1 })),
            ]
          : undefined
      }
      initialOptions={draft ? { signingOrder: draft.signingOrder, reminderDays: draft.reminderDays, expireDays: draft.expireDays } : undefined}
      initialSigners={draftSigners.length ? draftSigners : contact ? [{ name: fullName(contact), email: contact.email ?? "" }] : [{ name: "", email: "" }]}
      draft={draft ? { id: draft.id, title: draft.title, subject: draft.emailSubject ?? "", message: draft.emailMessage ?? "", doc: draft.bodyHtml } : null}
      initialFields={draft?.fields ? { ...draft.fields } : {
        effective_date: today,
        services: "",
        fee: "",
        client_address: ownerAddress,
        client_email: contact?.email ?? "",
        company_address: "",
        company_email: user?.gmailAddress ?? user?.email ?? "",
      }}
    />
  );
}

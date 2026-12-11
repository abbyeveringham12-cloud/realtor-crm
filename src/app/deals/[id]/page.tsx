import { features } from "@brand";
import Link from "next/link";
import { notFound } from "next/navigation";
import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { AutoField } from "@/components/auto-field";
import { DealContacts } from "@/components/deal-contacts";
import { AgreementsCard } from "@/components/agreements-card";
import { SequencesCard } from "@/components/sequences-card";
import { PhoneQuickActions, Timeline } from "@/components/timeline";
import { QuoCallSync } from "@/components/quo-call-sync";
import { deleteDeal } from "@/lib/actions";
import { type DealField, saveDealField } from "@/lib/record-actions";
import { daysSince, dateTime, fullName, money, relative } from "@/lib/format";

const rooms = ROOM_COUNTS.map((n) => ({ value: String(n), label: roomLabel(n) }));
const num = (v: string | null) => (v == null ? null : v.replace(/\.0+$/, ""));
import { DEAL_TYPES } from "@/lib/goals";
import { lifetimeValue } from "@/lib/ltv";
import { FURNISHING, GUEST_COUNTS, PROPERTY_TYPES, ROOM_COUNTS, guestLabel, revenueRange, roomLabel } from "@/lib/property";
import { getDeal, getDealContacts, getStageHistory, getStages, getTimeline, getUsers, scheduledEmailsFor } from "@/lib/queries";
import { ScheduledEmails } from "@/components/scheduled-emails";
import { recordContext } from "@/lib/record-context";
import { toTimelineItems } from "@/lib/timeline";

export const dynamic = "force-dynamic";


export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await getDeal(id);
  if (!row) notFound();
  const { deal, contact } = row;
  const [stages, users, history, timeline, contactOptions, extraContacts] = await Promise.all([
    getStages(),
    getUsers(),
    getStageHistory(id),
    getTimeline({ dealId: id, contactId: deal.contactId }),
    db
      .select({ id: schema.contacts.id, firstName: schema.contacts.firstName, lastName: schema.contacts.lastName, email: schema.contacts.email })
      .from(schema.contacts)
      .orderBy(asc(schema.contacts.firstName)),
    getDealContacts(id, deal.contactId),
  ]);
  const ctx = await recordContext({ contact, deals: [{ id: deal.id, name: deal.name }], dealId: id });
  const field = (f: DealField) => saveDealField.bind(null, id, f);
  const revenue = revenueRange(deal.revenueMin, deal.revenueMax);
  const ltv = lifetimeValue(deal.revenueMin, deal.revenueMax);
  const stageLabel = stages.find((s) => s.id === deal.stageId)?.label ?? "—";

  return (
    <div className="grid gap-4 p-4 lg:grid-cols-[300px_minmax(0,1fr)_280px]">
      {/* Left: deal summary and properties */}
      <aside className="space-y-4">
        <Link href="/deals" className="text-sm text-brand-700 hover:underline">← Deals</Link>
        {/* Phones: summary and action buttons first, like the board's quick view. */}
        <div className="card space-y-5 p-4 md:hidden">
          <header className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
              <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M3 7h14v10H3z M7 7V4h6v3" /></svg>
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="text-lg font-semibold leading-snug text-brand-700">{deal.name}</h1>
              <dl className="mt-1 space-y-0.5 text-sm text-slate-600">
                <div><dt className="inline text-slate-500">Projected revenue: </dt><dd className="inline">{revenue ?? "—"}</dd></div>
                <div><dt className="inline text-slate-500">Lifetime value: </dt><dd className="inline">{ltv !== null ? money(ltv) : "—"}</dd></div>
                <div><dt className="inline text-slate-500">Close date: </dt><dd className="inline">{deal.closeDate ? new Date(deal.closeDate).toLocaleDateString("en-US", { timeZone: "UTC" }) : "—"}</dd></div>
                <div><dt className="inline text-slate-500">Stage: </dt><dd className="inline">{stageLabel}</dd></div>
              </dl>
            </div>
          </header>
          <PhoneQuickActions />
        </div>
        <div className="card p-4">
          <h2 className="mb-2 text-sm font-semibold md:hidden">About this deal</h2>
          <AutoField label="Deal name" value={deal.name} save={field("name")} big hideLabel />
          {revenue && (
            <p className="mt-1 hidden text-lg md:block">
              {revenue}
              <span className="ml-1 text-xs text-slate-500">projected revenue</span>
            </p>
          )}
          {ltv !== null && (
            <p className="hidden text-sm md:block">
              {money(ltv)}
              <span className="ml-1 text-xs text-slate-500">lifetime value (5% × 5 years)</span>
            </p>
          )}
          <p className="mt-1 text-[11px] text-slate-400">Click any field to change it. Saves as you type.</p>
          <div className="mt-3 space-y-1.5">
            <AutoField label="Stage" type="select" value={deal.stageId} save={field("stageId")} options={stages.map((s) => ({ value: s.id, label: s.label }))} emptyLabel={null} hint={`In this stage ${daysSince(deal.stageEnteredAt)} days`} />
            <AutoField
              label="Deal type"
              type="select"
              value={deal.dealType}
              save={field("dealType")}
              options={DEAL_TYPES.map((t) => ({ value: t.value, label: t.label }))}
              emptyLabel="Not set"
            />
            <DealContacts
              dealId={id}
              mainContactId={deal.contactId}
              save={field("contactId")}
              options={contactOptions.map((c) => ({ value: c.id, label: fullName(c) }))}
              extras={extraContacts.map((c) => ({ id: c.id, name: fullName(c), detail: c.email ?? c.phone }))}
            />
            <AutoField label="Owner" type="select" value={deal.ownerId} save={field("ownerId")} options={users.map((u) => ({ value: u.id, label: u.name }))} emptyLabel="Unassigned" />
            <div className="min-w-0">
              <span className="text-sm text-slate-500">Projected revenue</span>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-4 pl-2">
                <AutoField label="Projected revenue from" type="number" value={num(deal.revenueMin)} save={field("revenueMin")} placeholder="From" hideLabel />
                <span className="text-xs text-slate-400">to</span>
                <AutoField label="Projected revenue to" type="number" value={num(deal.revenueMax)} save={field("revenueMax")} placeholder="To" hideLabel />
              </div>
            </div>
            <AutoField label="Close date" type="date" value={deal.closeDate ? new Date(deal.closeDate).toISOString().slice(0, 10) : null} save={field("closeDate")} />
          </div>

          <h2 className="mt-4 mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{features.propertyFields ? "Property" : "Address"}</h2>
          <div className="space-y-1.5">
            <AutoField label="Address" value={deal.address} save={field("address")} stacked />
            {features.propertyFields && (<>
            <AutoField label="Type" type="select" value={deal.propertyType} save={field("propertyType")} options={PROPERTY_TYPES.map((t) => ({ value: t.value, label: t.label }))} emptyLabel="--" />
            <AutoField label="Bedrooms" type="select" value={deal.bedrooms?.toString() ?? null} save={field("bedrooms")} options={rooms} emptyLabel="--" />
            <AutoField label="Bathrooms" type="select" value={deal.bathrooms?.toString() ?? null} save={field("bathrooms")} options={rooms} emptyLabel="--" />
            <AutoField
                label="Parking"
                type="select"
                value={deal.parking === true ? "yes" : deal.parking === false ? "no" : null}
                save={field("parking")}
                options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]}
                emptyLabel="--"
              />
            <AutoField label="Furnishing" type="select" value={deal.furnishing} save={field("furnishing")} options={FURNISHING.map((f) => ({ value: f.value, label: f.label }))} emptyLabel="--" />
            <AutoField label="Guest count" type="select" value={deal.guestCount?.toString() ?? null} save={field("guestCount")} options={GUEST_COUNTS.map((n) => ({ value: String(n), label: guestLabel(n) }))} emptyLabel="--" />
            </>)}
          </div>

          <div className="mt-4 space-y-1.5 border-t border-slate-100 pt-3">
            <AutoField label="Next step" value={deal.nextStep} save={field("nextStep")} stacked />
            <AutoField label="Description" type="textarea" value={deal.description} save={field("description")} rows={2} />
          </div>
          <dl className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-sm">
            <Row label="Created" value={relative(deal.createdAt)} />
          </dl>
          <form action={deleteDeal.bind(null, id)} className="mt-3">
            <button className="btn-danger w-full">Delete deal</button>
          </form>
        </div>
        <div className="card p-4">
          <h2 className="mb-2 text-sm font-semibold">Stage history</h2>
          <ol className="space-y-2 text-sm">
            {history.map((h) => (
              <li key={h.id} className="border-l-2 border-brand-500 pl-3">
                <p className="font-medium">{h.label}</p>
                <p className="text-xs text-slate-500">
                  {dateTime(h.enteredAt)}
                  {h.exitedAt ? ` → ${dateTime(h.exitedAt)}` : " → now"}
                </p>
              </li>
            ))}
            {history.length === 0 && <li className="text-slate-400">No history yet.</li>}
          </ol>
        </div>
      </aside>

      {/* Middle: activity */}
      <section className="min-w-0">
        <QuoCallSync contactId={deal.contactId} />
        <ScheduledEmails rows={await scheduledEmailsFor({ dealId: id })} />
        <Timeline items={toTimelineItems(timeline)} ctx={ctx} phoneActionsAbove />
      </section>

      {/* Right: associations */}
      <aside className="space-y-4">
        <SequencesCard contactId={deal.contactId} dealId={id} />
        <AgreementsCard dealId={id} />
        <div className="card p-4">
          <h2 className="mb-2 text-sm font-semibold">{extraContacts.length ? `Contacts (${extraContacts.length + (contact ? 1 : 0)})` : "Contact"}</h2>
          {contact ? (
            <div className="text-sm">
              <Link href={`/contacts/${contact.id}`} className="font-medium text-brand-700 hover:underline">{fullName(contact)}</Link>
              {extraContacts.length > 0 && <span className="ml-1.5 rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-brand-700">Main</span>}
              {contact.email && <p className="text-slate-600"><a href={`mailto:${contact.email}`}>{contact.email}</a></p>}
              {contact.phone && <p className="text-slate-600"><a href={`tel:${contact.phone}`}>{contact.phone}</a></p>}
              {features.propertyFields && contact.propertyType && <p className="mt-2 text-xs text-slate-500">Property: {contact.propertyType}{contact.bedrooms ? `, ${contact.bedrooms} bd` : ""}</p>}
            </div>
          ) : (
            <p className="text-sm text-slate-400">No contact linked. Pick one under Contact on the left.</p>
          )}
          {extraContacts.map((c) => (
            <div key={c.id} className="mt-3 border-t border-slate-100 pt-3 text-sm">
              <Link href={`/contacts/${c.id}`} className="font-medium text-brand-700 hover:underline">{fullName(c)}</Link>
              {c.email && <p className="text-slate-600"><a href={`mailto:${c.email}`}>{c.email}</a></p>}
              {c.phone && <p className="text-slate-600"><a href={`tel:${c.phone}`}>{c.phone}</a></p>}
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}

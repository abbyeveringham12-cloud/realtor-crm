import { features } from "@brand";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LEAD_STATUSES, LIFECYCLE_LABELS, LIFECYCLE_STAGES, leadStatusLabel } from "@/components/contact-form";
import { AutoField } from "@/components/auto-field";
import { EditOptionsButton } from "@/components/options-editor";
import { MergeContactButton } from "@/components/merge-contact";
import { getContactOptions, toGroupOptions } from "@/lib/contact-options";
import { type ContactField, saveContactField } from "@/lib/record-actions";
import { GroupsSelect } from "@/components/groups-select";
import { AgreementsCard } from "@/components/agreements-card";
import { SequencesCard } from "@/components/sequences-card";
import { Timeline } from "@/components/timeline";
import { QuoCallSync } from "@/components/quo-call-sync";
import { deleteContact } from "@/lib/actions";
import { fullName, initials, relative } from "@/lib/format";
import { revenueRange } from "@/lib/property";
import { getContact, getContactDeals, getStages, getTimeline, getUsers, scheduledEmailsFor } from "@/lib/queries";
import { ScheduledEmails } from "@/components/scheduled-emails";
import { recordContext } from "@/lib/record-context";
import { toTimelineItems } from "@/lib/timeline";

export const dynamic = "force-dynamic";

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await getContact(id);
  if (!row) notFound();
  const { contact: c, owner } = row;
  const [deals, timeline, stages, scheduled, users, lists] = await Promise.all([
    getContactDeals(id),
    getTimeline({ contactId: id }),
    getStages(),
    scheduledEmailsFor({ contactId: id }),
    getUsers(),
    getContactOptions(),
  ]);
  const field = (f: ContactField) => saveContactField.bind(null, id, f);
  const name = fullName(c);
  const ctx = await recordContext({ contact: c, deals: deals.map((d) => ({ id: d.id, name: d.name })) });

  return (
    <div className="grid gap-4 p-4 lg:grid-cols-[300px_minmax(0,1fr)_280px]">
      <aside className="space-y-4">
        <Link href="/contacts" className="text-sm text-brand-700 hover:underline">← Contacts</Link>
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-100 text-base font-semibold text-brand-700">
              {initials(name)}
            </div>
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-3">
              <AutoField label="First name" value={c.firstName} save={field("firstName")} stacked />
              <AutoField label="Last name" value={c.lastName} save={field("lastName")} stacked />
            </div>
          </div>
          <div className="mt-2 space-y-1.5">
            <AutoField
              label="Email"
              type="email"
              value={c.email}
              save={field("email")}
              stacked
              labelAction={c.email ? <a href={`mailto:${c.email}`} className="text-[11px] font-medium text-brand-700 hover:underline">Email</a> : null}
            />
            <AutoField
              label="Phone"
              type="tel"
              value={c.phone}
              save={field("phone")}
              stacked
              labelAction={c.phone ? <a href={`tel:${c.phone}`} className="text-[11px] font-medium text-brand-700 hover:underline">Call</a> : null}
            />
          </div>
        </div>
        <div className="card p-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">About this contact</h2>
            <span className="text-[11px] text-slate-400">Saves as you type</span>
          </div>
          <div className="space-y-1.5">
            <AutoField label="Lifecycle stage" type="select" value={c.lifecycleStage} save={field("lifecycleStage")} options={LIFECYCLE_STAGES.map((s) => ({ value: s, label: LIFECYCLE_LABELS[s]! }))} emptyLabel="--" />
            <AutoField label="Lead status" type="select" value={c.leadStatus} save={field("leadStatus")} options={LEAD_STATUSES.map((s) => ({ value: s, label: leadStatusLabel(s) }))} emptyLabel="--" />
            <AutoField label="Contact owner" type="select" value={c.ownerId} save={field("ownerId")} options={users.map((u) => ({ value: u.id, label: u.name }))} emptyLabel="Unassigned" />
            <AutoField
              label="Lead source"
              type="select"
              value={c.leadSource}
              save={field("leadSource")}
              options={lists.leadSources.map((o) => ({ value: o.value, label: o.label }))}
              emptyLabel="--"
              labelAction={<EditOptionsButton kind="lead_source" options={lists.leadSources} editable={lists.editable} />}
            />
            <div className="grid min-w-0 grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-center gap-x-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-1.5">
                <span className="text-sm text-slate-500">Groups</span>
                <EditOptionsButton kind="group" options={lists.groups} editable={lists.editable} />
              </div>
              <div className="group -mx-1 min-w-0">
                <GroupsSelect contactId={c.id} value={c.groups} options={toGroupOptions(lists)} />
              </div>
            </div>
            <AutoField label="Address" value={c.address} save={field("address")} stacked />
            <AutoField label="City" value={c.city} save={field("city")} />
            <AutoField label="Message" type="textarea" value={c.message} save={field("message")} rows={2} />
          </div>
          {features.propertyFields && (
            <>
              <h3 className="mt-4 mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Property</h3>
              <div className="space-y-1.5">
                <AutoField label="Property type" value={c.propertyType} save={field("propertyType")} />
                <AutoField label="Bedrooms" value={c.bedrooms} save={field("bedrooms")} />
                <AutoField label="Rental interest" value={c.rentalInterest} save={field("rentalInterest")} />
                <AutoField label="Currently renting" value={c.currentlyRenting} save={field("currentlyRenting")} />
              </div>
            </>
          )}
          <dl className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-sm">
            <Row label="Record source" value={c.source ?? "—"} />
            <Row label="Created" value={relative(c.createdAt)} />
          </dl>
        </div>
        <div className="card space-y-2 p-4">
          <MergeContactButton contactId={id} />
          <form action={deleteContact.bind(null, id)}>
            <button className="btn-danger w-full">Delete contact</button>
          </form>
        </div>
      </aside>

      <section className="min-w-0">
        <QuoCallSync contactId={c.id} />
        <ScheduledEmails rows={scheduled} />
        <Timeline
          items={toTimelineItems(timeline)}
          ctx={ctx}
          dealPanel={{ stages: stages.map((s) => ({ id: s.id, label: s.label })) }}
        />
      </section>

      <aside className="space-y-4">
        <div className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Deals ({deals.length})</h2>
            <Link href={`/deals/new?contactId=${id}`} className="text-xs text-brand-700 hover:underline">+ Add</Link>
          </div>
          <ul className="space-y-2 text-sm">
            {deals.map((d) => (
              <li key={d.id} className="rounded border border-slate-200 p-2">
                <Link href={`/deals/${d.id}`} className="font-medium text-brand-700 hover:underline">{d.name}</Link>
                <p className="text-xs text-slate-500">{d.stageLabel}{revenueRange(d.revenueMin, d.revenueMax) ? ` · ${revenueRange(d.revenueMin, d.revenueMax)}` : ""}</p>
              </li>
            ))}
            {deals.length === 0 && <li className="text-slate-400">No deals.</li>}
          </ul>
        </div>
        <SequencesCard contactId={id} />
        <AgreementsCard contactId={id} />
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

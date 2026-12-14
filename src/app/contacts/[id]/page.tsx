import { and, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { Avatar } from "@/components/avatar";
import { emailAvatarUrl } from "@/lib/avatar-url";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LIFECYCLE_LABELS, LIFECYCLE_STAGES, leadStatusLabel } from "@/components/contact-form";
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
import { fullName, relative } from "@/lib/format";
import { Icon } from "@/components/nav-icons";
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
  const lastTouch = timeline.find((t) => t.activity.type !== "task" && t.activity.type !== "note")?.activity.occurredAt ?? null;
  const dealIds = deals.map((d) => d.id);
  const relationships = dealIds.length
    ? await db
        .selectDistinct({ id: schema.contacts.id, firstName: schema.contacts.firstName, lastName: schema.contacts.lastName, email: schema.contacts.email })
        .from(schema.contacts)
        .where(
          and(
            ne(schema.contacts.id, id),
            or(
              sql`${schema.contacts.id} in (select contact_id from deals where id in (${sql.join(dealIds.map((d) => sql`${d}`), sql`, `)}))`,
              sql`${schema.contacts.id} in (select contact_id from deal_contacts where deal_id in (${sql.join(dealIds.map((d) => sql`${d}`), sql`, `)}))`,
            ),
          ),
        )
        .limit(20)
    : [];
  const stageOptions = [
    ...lists.stages.map((s) => ({ value: s.value, label: leadStatusLabel(s.value) })),
    ...(c.leadStatus && !lists.stages.some((s) => s.value === c.leadStatus) ? [{ value: c.leadStatus, label: leadStatusLabel(c.leadStatus) }] : []),
  ];
  const ctx = await recordContext({ contact: c, deals: deals.map((d) => ({ id: d.id, name: d.name })) });

  return (
    <div className="grid gap-4 p-4 lg:grid-cols-[300px_minmax(0,1fr)_280px]">
      <aside className="self-start">
        <Link href="/contacts" className="mb-2 inline-block text-sm font-medium text-brand-700 hover:underline">‹ Back to People</Link>
        <div className="card divide-y divide-slate-200">
          <div className="p-4">
            <div className="flex items-center gap-3">
              <Avatar name={name} src={emailAvatarUrl(c.email, 120)} size={56} />
              <div className="min-w-0">
                <h1 className="truncate text-[19px] font-medium leading-tight">{name}</h1>
                <p className="text-xs text-slate-500" suppressHydrationWarning>
                  Last communication {lastTouch ? relative(lastTouch) : "none yet"}
                </p>
              </div>
            </div>
            <div className="mt-3 space-y-1">
              <IconRow icon="phone">
                <AutoField label="Phone" type="tel" value={c.phone} save={field("phone")} placeholder="Add phone" hideLabel />
              </IconRow>
              <IconRow icon="mail">
                <AutoField label="Email" type="email" value={c.email} save={field("email")} placeholder="Add email" hideLabel />
              </IconRow>
              <IconRow icon="home">
                <AutoField label="Address" value={c.address} save={field("address")} placeholder="Add address" hideLabel />
              </IconRow>
            </div>
            {(c.phone || c.email) && (
              <div className="mt-3 flex gap-2">
                {c.phone && <a href={`tel:${c.phone}`} className="btn-secondary flex-1 rounded-full">Call</a>}
                {c.email && <a href={`mailto:${c.email}`} className="btn-secondary flex-1 rounded-full">Email</a>}
              </div>
            )}
          </div>

          <Section title="Relationships" icon="people">
            {relationships.length ? (
              <ul className="space-y-1.5">
                {relationships.map((r) => (
                  <li key={r.id} className="flex items-center gap-2">
                    <Avatar name={fullName(r)} src={emailAvatarUrl(r.email)} size={24} />
                    <Link href={`/contacts/${r.id}`} className="text-brand-700 hover:underline">{fullName(r)}</Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-500">No relationships. People on the same deal show here.</p>
            )}
          </Section>

          <Section title="Details" icon="list">
            <div className="space-y-1.5">
              <AutoField label="First name" value={c.firstName} save={field("firstName")} />
              <AutoField label="Last name" value={c.lastName} save={field("lastName")} />
              <AutoField label="Stage" type="select" value={c.leadStatus} save={field("leadStatus")} options={stageOptions} emptyLabel="--" labelAction={<EditOptionsButton kind="lead_status" options={lists.stages} editable={lists.editable} />} />
              <AutoField label="Assigned to" type="select" value={c.ownerId} save={field("ownerId")} options={users.map((u) => ({ value: u.id, label: u.name }))} emptyLabel="Unassigned" />
              <AutoField
                label="Source"
                type="select"
                value={c.leadSource}
                save={field("leadSource")}
                options={lists.leadSources.map((o) => ({ value: o.value, label: o.label }))}
                emptyLabel="--"
                labelAction={<EditOptionsButton kind="lead_source" options={lists.leadSources} editable={lists.editable} />}
                hint={`Added ${relative(c.createdAt)}`}
              />
              <AutoField label="Price" value={c.price} save={field("price")} placeholder="e.g. $500,000" />
              <AutoField label="Timeframe" value={c.timeframe} save={field("timeframe")} placeholder="e.g. 3-6 months" />
              <div className="grid min-w-0 grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-center gap-x-3">
                <div className="flex min-w-0 flex-wrap items-center gap-x-1.5">
                  <span className="text-sm text-slate-500">Tags</span>
                  <EditOptionsButton kind="group" options={lists.groups} editable={lists.editable} />
                </div>
                <div className="group -mx-1 min-w-0">
                  <GroupsSelect contactId={c.id} value={c.groups} options={toGroupOptions(lists)} showPlus />
                </div>
              </div>
            </div>
          </Section>

          <Section title="Financing" icon="money" closed={!c.financing}>
            <AutoField label="Financing" type="textarea" value={c.financing} save={field("financing")} rows={2} placeholder="Lender, pre-approval amount, down payment…" hideLabel />
          </Section>

          <Section title="Background" icon="info">
            <AutoField label="Background" type="textarea" value={c.background ?? c.message} save={field("background")} rows={3} placeholder="Add background" hideLabel />
          </Section>

          <Section title="Social profile" icon="globe">
            <p>
              <span className="mr-2 font-semibold">Google</span>
              <a href={`https://www.google.com/search?q=${encodeURIComponent([name, c.city].filter(Boolean).join(" "))}`} target="_blank" rel="noopener noreferrer" className="text-brand-700 hover:underline">
                Search {name}
              </a>
            </p>
          </Section>

          <Section title="Custom fields" icon="note">
            <div className="space-y-1.5">
              <AutoField label="Occupation" value={c.occupation} save={field("occupation")} />
              <AutoField label="Birthday" type="date" value={c.birthday} save={field("birthday")} />
              <AutoField label="Kids names" value={c.kidsNames} save={field("kidsNames")} />
              <AutoField label="Have any pets" value={c.pets} save={field("pets")} />
              <AutoField label="Referred deals" value={c.referredDeals} save={field("referredDeals")} />
              <AutoField label="Referred from" value={c.referredBy} save={field("referredBy")} />
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-brand-700 hover:underline">Show all fields</summary>
              <div className="mt-2 space-y-1.5">
                <AutoField label="City" value={c.city} save={field("city")} />
                <AutoField label="Message" type="textarea" value={c.message} save={field("message")} rows={2} />
                <AutoField label="Lifecycle stage" type="select" value={c.lifecycleStage} save={field("lifecycleStage")} options={LIFECYCLE_STAGES.map((s) => ({ value: s, label: LIFECYCLE_LABELS[s]! }))} emptyLabel="--" />
                <Row label="Record source" value={c.source ?? "—"} />
              </div>
            </details>
          </Section>

          <div className="space-y-2 p-4">
            <MergeContactButton contactId={id} />
            <form action={deleteContact.bind(null, id)}>
              <button className="flex items-center gap-1.5 text-sm text-red-600 hover:underline">
                <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11" /></svg>
                Delete person
              </button>
            </form>
          </div>
        </div>
      </aside>

      <section className="min-w-0">
        <QuoCallSync contactId={c.id} />
        <ScheduledEmails rows={scheduled} />
        <Timeline
          items={toTimelineItems(timeline)}
          ctx={ctx}
          dealPanel={{ stages: stages.map((s) => ({ id: s.id, label: s.label, pipeline: s.pipeline })) }}
        />
      </section>

      <aside className="space-y-4">
        <div className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="panel-head"><Icon name="deals" />Deals ({deals.length})</h2>
            <Link href={`/deals/new?contactId=${id}`} className="add-dot" title="Add deal" aria-label="Add deal">+</Link>
          </div>
          <ul className="space-y-2 text-sm">
            {deals.map((d) => (
              <li key={d.id} className="rounded-md border border-slate-200 p-2.5 hover:border-brand-500">
                <Link href={`/deals/${d.id}`} className="font-medium text-brand-700 hover:underline">{d.name}</Link>
                <p className="text-xs text-slate-500">{d.stageLabel}{revenueRange(d.revenueMin, d.revenueMax) ? ` · ${revenueRange(d.revenueMin, d.revenueMax)}` : ""}</p>
              </li>
            ))}
            {deals.length === 0 && <li className="text-slate-500">No deals yet</li>}
          </ul>
        </div>
        <SequencesCard contactId={id} />
        <AgreementsCard contactId={id} />
      </aside>
    </div>
  );
}

const SECTION_ICONS: Record<string, string> = {
  people: "M7 8a3 3 0 1 0 0-.01M2 17c.6-3 2.6-4.5 5-4.5s4.4 1.5 5 4.5M13 4.5a2.8 2.8 0 0 1 0 5.4M15 12.5c1.6.5 2.6 2 3 4.5",
  list: "M7 5h10M7 10h10M7 15h10M3 5h1M3 10h1M3 15h1",
  money: "M2 5h16v10H2z M10 10m-2.3 0a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0",
  info: "M10 10m-7.5 0a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0 -15 0 M10 9v5 M10 6.5v.01",
  globe: "M10 10m-7.5 0a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0 -15 0 M2.5 10h15 M10 2.5c2.2 2.2 2.2 12.8 0 15 M10 2.5c-2.2 2.2-2.2 12.8 0 15",
  note: "M4 16l1-4 8-8 3 3-8 8z M11 6l3 3",
  phone: "M5 3h3l1.5 4-2 1.2a9 9 0 0 0 4.3 4.3L13 10.5l4 1.5v3a1.6 1.6 0 0 1-1.6 1.6A13 13 0 0 1 3.4 4.6 1.6 1.6 0 0 1 5 3",
  mail: "M3 5h14v10H3z M3 6l7 5 7-5",
  home: "M3 9l7-6 7 6M5 8v9h10V8",
};

function SvgIcon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 20 20" className="size-4 shrink-0 text-slate-500" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={SECTION_ICONS[name]} />
    </svg>
  );
}

function IconRow({ icon, children }: { icon: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <SvgIcon name={icon} />
      <div className="min-w-0 flex-1 [&_input]:text-brand-700">{children}</div>
    </div>
  );
}

/** Collapsible profile section, like a follow-up CRM's left column. */
function Section({ title, icon, children, closed }: { title: string; icon: string; children: React.ReactNode; closed?: boolean }) {
  return (
    <details open={!closed} className="group/sec px-4 py-3 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 py-0.5 text-[15px] font-medium text-[#1d2833] [&::-webkit-details-marker]:hidden">
        <SvgIcon name={icon} />
        {title}
        <svg viewBox="0 0 10 6" className="ml-auto size-2.5 fill-slate-400 transition-transform group-open/sec:rotate-180" aria-hidden><path d="M0 0h10L5 6z" /></svg>
      </summary>
      <div className="mt-2.5">{children}</div>
    </details>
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

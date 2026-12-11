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

const num = (v: string | null) => (v == null ? null : v.replace(/\.0+$/, ""));
import { pipelineLabel } from "@/lib/pipelines";
import { revenueRange } from "@/lib/property";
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
  const day = (v: Date | null) => (v ? new Date(v).toISOString().slice(0, 10) : null);
  const st = stages.find((s) => s.id === deal.stageId);
  const stageLabel = st ? `${pipelineLabel(st.pipeline)} › ${st.label}` : "—";

  return (
    <div className="grid gap-4 p-4 lg:grid-cols-[300px_minmax(0,1fr)_280px]">
      {/* Left: deal summary and properties */}
      <aside className="space-y-4">
        <Link href={`/deals?p=${st?.pipeline ?? "buyers"}`} className="text-sm font-medium text-brand-700 hover:underline">‹ Back to Deals</Link>
        {/* Phones: summary and action buttons first, like the board's quick view. */}
        <div className="card space-y-5 p-4 md:hidden">
          <header className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
              <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M3 7h14v10H3z M7 7V4h6v3" /></svg>
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="text-lg font-semibold leading-snug text-brand-700">{deal.name}</h1>
              <dl className="mt-1 space-y-0.5 text-sm text-slate-600">
                <div><dt className="inline text-slate-500">Price: </dt><dd className="inline">{money(deal.price) ?? "—"}</dd></div>
                <div><dt className="inline text-slate-500">Commission: </dt><dd className="inline">{revenue ?? "—"}</dd></div>
                <div><dt className="inline text-slate-500">Close date: </dt><dd className="inline">{deal.closeDate ? new Date(deal.closeDate).toLocaleDateString("en-US", { timeZone: "UTC" }) : "—"}</dd></div>
                <div><dt className="inline text-slate-500">Stage: </dt><dd className="inline">{stageLabel}</dd></div>
              </dl>
            </div>
          </header>
          <PhoneQuickActions />
        </div>
        <div className="card p-4">
          <p className="text-xs text-slate-500">Created {relative(deal.createdAt)}</p>
          <AutoField label="Deal name" value={deal.name} save={field("name")} big hideLabel />
          <p className="mt-0.5 text-sm font-medium text-brand-700">{stageLabel}</p>
          <p className="mt-1 text-[11px] text-slate-400">Click any field to change it. Saves as you type.</p>
          <div className="mt-3 space-y-1.5">
            <AutoField
              label="Stage"
              type="select"
              value={deal.stageId}
              save={field("stageId")}
              options={stages.map((s) => ({ value: s.id, label: `${pipelineLabel(s.pipeline)} › ${s.label}` }))}
              emptyLabel={null}
              hint={`In this stage ${daysSince(deal.stageEnteredAt)} days`}
            />
            <AutoField label="Price" type="number" value={num(deal.price)} save={field("price")} placeholder="$" />
            <AutoField label="Close date" type="date" value={day(deal.closeDate)} save={field("closeDate")} />
            <AutoField label="Earnest money due" type="date" value={day(deal.earnestMoneyDue)} save={field("earnestMoneyDue")} />
            <AutoField label="Mutual acceptance" type="date" value={day(deal.mutualAcceptance)} save={field("mutualAcceptance")} />
            <AutoField label="Due diligence" type="date" value={day(deal.dueDiligence)} save={field("dueDiligence")} />
            <AutoField label="Final walk through" type="date" value={day(deal.finalWalkthrough)} save={field("finalWalkthrough")} />
            <AutoField label="Possession" type="date" value={day(deal.possession)} save={field("possession")} />
            <AutoField label="Commission" type="number" value={num(deal.revenueMax ?? deal.revenueMin)} save={field("commission")} placeholder="$" />
            <AutoField label="Agent split" value={deal.agentSplit} save={field("agentSplit")} />
            <AutoField label="Team split" value={deal.teamSplit} save={field("teamSplit")} />
            <DealContacts
              dealId={id}
              mainContactId={deal.contactId}
              save={field("contactId")}
              options={contactOptions.map((c) => ({ value: c.id, label: fullName(c) }))}
              extras={extraContacts.map((c) => ({ id: c.id, name: fullName(c), detail: c.email ?? c.phone }))}
            />
            <AutoField label="Team" type="select" value={deal.ownerId} save={field("ownerId")} options={users.map((u) => ({ value: u.id, label: u.name }))} emptyLabel="Unassigned" />
            <AutoField label="Property address" value={deal.address} save={field("address")} stacked />
            <AutoField label="Description" type="textarea" value={deal.description} save={field("description")} rows={3} />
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
          <h2 className="panel-head mb-2">People</h2>
          {contact ? (
            <div className="text-sm">
              <Link href={`/contacts/${contact.id}`} className="font-medium text-brand-700 hover:underline">{fullName(contact)}</Link>
              {extraContacts.length > 0 && <span className="ml-1.5 rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-brand-700">Main</span>}
              {contact.email && <p className="text-slate-600"><a href={`mailto:${contact.email}`}>{contact.email}</a></p>}
              {contact.phone && <p className="text-slate-600"><a href={`tel:${contact.phone}`}>{contact.phone}</a></p>}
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

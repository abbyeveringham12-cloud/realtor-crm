import type { Deal, User } from "@/db/schema";
import { PIPELINES } from "@/lib/pipelines";

type ContactOption = { id: string; label: string };
type StageOption = { id: string; label: string; pipeline?: string };

const d = (v: Date | null | undefined) => (v ? new Date(v).toISOString().slice(0, 10) : "");
const n = (v: string | null | undefined) => (v == null ? "" : v.replace(/\.0+$/, ""));

/** Small upper-case field label, like a follow-up CRM's deal card. */
function F({ label, htmlFor, children, wide }: { label: string; htmlFor: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : undefined}>
      <label htmlFor={htmlFor} className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">
        {label}
      </label>
      {children}
    </div>
  );
}

/**
 * Deal fields: price, key dates, commission and splits, people, address and description.
 * Commission is saved as the deal's revenue, so the dashboard and growth goal keep working.
 */
export function DealFields({
  deal,
  stages,
  users,
  contacts,
  defaultContactId,
  defaultName,
  defaultStageId,
}: {
  deal?: Deal;
  stages: StageOption[];
  users: Pick<User, "id" | "name">[];
  contacts: ContactOption[];
  defaultContactId?: string;
  /** Pre-filled deal name for a new deal. */
  defaultName?: string;
  defaultStageId?: string;
}) {
  const grouped = PIPELINES.map((p) => ({ ...p, stages: stages.filter((s) => (s.pipeline ?? "buyers") === p.key) })).filter((g) => g.stages.length);
  const commission = deal ? n(deal.revenueMax ?? deal.revenueMin) : "";
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-4">
      <F label="Property address or deal name" htmlFor="name" wide>
        <input id="name" name="name" required defaultValue={deal?.name ?? defaultName ?? ""} className="input" />
      </F>
      <F label="Stage" htmlFor="stageId" wide>
        <select id="stageId" name="stageId" defaultValue={deal?.stageId ?? defaultStageId ?? stages[0]?.id} className="input">
          {grouped.length > 1
            ? grouped.map((g) => (
                <optgroup key={g.key} label={g.label}>
                  {g.stages.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </optgroup>
              ))
            : stages.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
        </select>
      </F>
      <F label="Price" htmlFor="price">
        <input id="price" name="price" inputMode="decimal" placeholder="$" defaultValue={n(deal?.price)} className="input" />
      </F>
      <F label="Close date" htmlFor="closeDate">
        <input id="closeDate" name="closeDate" type="date" defaultValue={d(deal?.closeDate)} className="input" />
      </F>
      <F label="Earnest money due" htmlFor="earnestMoneyDue">
        <input id="earnestMoneyDue" name="earnestMoneyDue" type="date" defaultValue={d(deal?.earnestMoneyDue)} className="input" />
      </F>
      <F label="Mutual acceptance" htmlFor="mutualAcceptance">
        <input id="mutualAcceptance" name="mutualAcceptance" type="date" defaultValue={d(deal?.mutualAcceptance)} className="input" />
      </F>
      <F label="Due diligence" htmlFor="dueDiligence">
        <input id="dueDiligence" name="dueDiligence" type="date" defaultValue={d(deal?.dueDiligence)} className="input" />
      </F>
      <F label="Final walk through" htmlFor="finalWalkthrough">
        <input id="finalWalkthrough" name="finalWalkthrough" type="date" defaultValue={d(deal?.finalWalkthrough)} className="input" />
      </F>
      <F label="Possession" htmlFor="possession">
        <input id="possession" name="possession" type="date" defaultValue={d(deal?.possession)} className="input" />
      </F>
      <div />
      <F label="Commission" htmlFor="commission">
        <input id="commission" name="commission" inputMode="decimal" placeholder="$" defaultValue={commission} className="input" />
      </F>
      <div className="space-y-2">
        <F label="Agent split" htmlFor="agentSplit">
          <input id="agentSplit" name="agentSplit" placeholder="e.g. 70/30" defaultValue={deal?.agentSplit ?? ""} className="input" />
        </F>
        <F label="Team split" htmlFor="teamSplit">
          <input id="teamSplit" name="teamSplit" placeholder="e.g. Braden 50%" defaultValue={deal?.teamSplit ?? ""} className="input" />
        </F>
      </div>
      <F label="People" htmlFor="contactId">
        <select id="contactId" name="contactId" defaultValue={deal?.contactId ?? defaultContactId ?? ""} className="input">
          <option value="">No one yet</option>
          {contacts.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
      </F>
      <F label="Team" htmlFor="ownerId">
        <select id="ownerId" name="ownerId" defaultValue={deal?.ownerId ?? ""} className="input">
          <option value="">Me</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </select>
      </F>
      <F label="Property address" htmlFor="address" wide>
        <input id="address" name="address" autoComplete="off" defaultValue={deal?.address ?? ""} className="input" />
      </F>
      <F label="Description" htmlFor="description" wide>
        <textarea id="description" name="description" rows={3} defaultValue={deal?.description ?? ""} className="input" />
      </F>
    </div>
  );
}

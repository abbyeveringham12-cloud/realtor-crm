import { features } from "@brand";
import type { Deal, Stage, User } from "@/db/schema";
import { DEAL_TYPES } from "@/lib/goals";
import { RevenueFields } from "./revenue-fields";
import { FURNISHING, GUEST_COUNTS, PROPERTY_TYPES, ROOM_COUNTS, guestLabel, roomLabel } from "@/lib/property";

type ContactOption = { id: string; label: string };

export function DealFields({
  deal,
  stages,
  users,
  contacts,
  defaultContactId,
  defaultName,
}: {
  deal?: Deal;
  stages: Pick<Stage, "id" | "label">[];
  users: Pick<User, "id" | "name">[];
  contacts: ContactOption[];
  defaultContactId?: string;
  /** Pre-filled deal name for a new deal. */
  defaultName?: string;
}) {
  const d = (v: Date | null | undefined) => (v ? new Date(v).toISOString().slice(0, 10) : "");
  return (
    <div className="space-y-3">
      <div>
        <label className="label" htmlFor="name">Deal name</label>
        <input id="name" name="name" required defaultValue={deal?.name ?? defaultName ?? ""} className="input" />
      </div>
      <div>
        <label className="label" htmlFor="stageId">Stage</label>
        <select id="stageId" name="stageId" defaultValue={deal?.stageId ?? stages[0]?.id} className="input">
          {stages.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="dealType">Deal type</label>
        <select id="dealType" name="dealType" defaultValue={deal?.dealType ?? ""} className="input">
          <option value="">Not set</option>
          {DEAL_TYPES.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
        <p className="mt-1 text-xs text-slate-500">Counts toward the growth goal for its deal type once the deal is won.</p>
      </div>
      <div>
        <label className="label" htmlFor="contactId">Contact</label>
        <select id="contactId" name="contactId" defaultValue={deal?.contactId ?? defaultContactId ?? ""} className="input">
          <option value="">No contact</option>
          {contacts.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="ownerId">Owner</label>
        <select id="ownerId" name="ownerId" defaultValue={deal?.ownerId ?? ""} className="input">
          <option value="">Me</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </select>
      </div>
      <RevenueFields min={deal?.revenueMin} max={deal?.revenueMax} />
      <div>
        <label className="label" htmlFor="closeDate">Close date</label>
        <input id="closeDate" name="closeDate" type="date" defaultValue={d(deal?.closeDate)} className="input" />
      </div>

      <div className="border-t border-slate-200 pt-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{features.propertyFields ? "Property" : "Address"}</p>
        <div className="space-y-3">
          <div>
            <label className="label" htmlFor="address">Address</label>
            <input id="address" name="address" autoComplete="off" defaultValue={deal?.address ?? ""} className="input" />
          </div>
          {features.propertyFields && (<>
          <div>
            <label className="label" htmlFor="propertyType">Property type</label>
            <select id="propertyType" name="propertyType" defaultValue={deal?.propertyType ?? ""} className="input">
              <option value="">Select…</option>
              {PROPERTY_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="bedrooms">Bedrooms</label>
              <select id="bedrooms" name="bedrooms" defaultValue={deal?.bedrooms ?? ""} className="input">
                <option value="">Select…</option>
                {ROOM_COUNTS.map((n) => (
                  <option key={n} value={n}>{roomLabel(n)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="bathrooms">Bathrooms</label>
              <select id="bathrooms" name="bathrooms" defaultValue={deal?.bathrooms ?? ""} className="input">
                <option value="">Select…</option>
                {ROOM_COUNTS.map((n) => (
                  <option key={n} value={n}>{roomLabel(n)}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="parking">Parking</label>
              <select
                id="parking"
                name="parking"
                defaultValue={deal?.parking === true ? "yes" : deal?.parking === false ? "no" : ""}
                className="input"
              >
                <option value="">Select…</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="furnishing">Furnishing</label>
              <select id="furnishing" name="furnishing" defaultValue={deal?.furnishing ?? ""} className="input">
                <option value="">Select…</option>
                {FURNISHING.map((f) => (
                  <option key={f.value} value={f.value}>{f.label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="guestCount">Guest count</label>
              <select id="guestCount" name="guestCount" defaultValue={deal?.guestCount ?? ""} className="input">
                <option value="">Select…</option>
                {GUEST_COUNTS.map((n) => (
                  <option key={n} value={n}>{guestLabel(n)}</option>
                ))}
              </select>
            </div>
          </div>
          </>)}
        </div>
      </div>

      <div>
        <label className="label" htmlFor="nextStep">Next step</label>
        <input id="nextStep" name="nextStep" defaultValue={deal?.nextStep ?? ""} className="input" />
      </div>
      <div>
        <label className="label" htmlFor="description">Description</label>
        <textarea id="description" name="description" rows={3} defaultValue={deal?.description ?? ""} className="input" />
      </div>
    </div>
  );
}

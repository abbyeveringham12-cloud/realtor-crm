import { features } from "@brand";
import { leadSources } from "@brand";
import type { Contact } from "@/db/schema";

export const LIFECYCLE_STAGES = ["subscriber", "lead", "marketingqualifiedlead", "salesqualifiedlead", "opportunity", "customer", "evangelist", "other"];
export const LIFECYCLE_LABELS: Record<string, string> = {
  subscriber: "Subscriber",
  lead: "Lead",
  marketingqualifiedlead: "Marketing qualified lead",
  salesqualifiedlead: "Sales qualified lead",
  opportunity: "Opportunity",
  customer: "Customer",
  evangelist: "Evangelist",
  other: "Other",
};
export const LEAD_STATUSES = ["NEW", "OPEN", "IN_PROGRESS", "OPEN_DEAL", "UNQUALIFIED", "ATTEMPTED_TO_CONTACT", "CONNECTED", "BAD_TIMING", "reservation contact"];

/** Starting "Lead source" choices (brand.config.ts). */
export const LEAD_SOURCES = leadSources;

export function leadStatusLabel(s: string | null) {
  if (!s) return "—";
  return s.includes("_") || s === s.toUpperCase() ? s.toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : s;
}

const text = (name: keyof Contact, label: string, c?: Contact, type = "text") => (
  <div key={name}>
    <label className="label" htmlFor={name}>{label}</label>
    <input id={name} name={name} type={type} defaultValue={(c?.[name] as string | null) ?? ""} className="input" />
  </div>
);

export function ContactFields({ contact: c, leadSources = LEAD_SOURCES }: { contact?: Contact; leadSources?: string[] }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {text("firstName", "First name", c)}
        {text("lastName", "Last name", c)}
      </div>
      {text("email", "Email", c, "email")}
      {text("phone", "Phone", c, "tel")}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="lifecycleStage">Lifecycle stage</label>
          <select id="lifecycleStage" name="lifecycleStage" defaultValue={c?.lifecycleStage ?? "lead"} className="input">
            {LIFECYCLE_STAGES.map((s) => (
              <option key={s} value={s}>{LIFECYCLE_LABELS[s]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="leadStatus">Lead status</label>
          <select id="leadStatus" name="leadStatus" defaultValue={c?.leadStatus ?? ""} className="input">
            <option value="">—</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>{leadStatusLabel(s)}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="leadSource">Lead source</label>
          <select id="leadSource" name="leadSource" defaultValue={c?.leadSource ?? ""} className="input">
            <option value="">—</option>
            {leadSources.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
            {c?.leadSource && !leadSources.includes(c.leadSource) && <option value={c.leadSource}>{c.leadSource}</option>}
          </select>
        </div>
        {text("address", "Address", c)}
        {text("city", "City", c)}
      </div>
      <div>
        <label className="label" htmlFor="message">Message</label>
        <textarea id="message" name="message" rows={3} defaultValue={c?.message ?? ""} className="input" />
      </div>
      <input type="hidden" name="source" defaultValue={c?.source ?? ""} />
      {features.propertyFields && (
        <>
          <p className="pt-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Property</p>
          <div className="grid grid-cols-2 gap-3">
            {text("propertyType", "Property type", c)}
            {text("bedrooms", "Bedrooms", c)}
            {text("rentalInterest", "Rental interest", c)}
            {text("currentlyRenting", "Currently renting", c)}
          </div>
        </>
      )}
    </div>
  );
}

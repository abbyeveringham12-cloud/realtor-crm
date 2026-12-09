import { features } from "@brand";
import Link from "next/link";
import { DEAL_TYPES } from "@/lib/goals";
import { FURNISHING, PROPERTY_TYPES, ROOM_COUNTS, roomLabel } from "@/lib/property";
import { PROPERTY_FILTER_KEYS, type DealSearch } from "@/lib/deal-filters";

/**
 * The Property filter row (type, beds, baths, parking, furnishing, deal type, revenue). Its fields join
 * the form `formId`, which <AutoFilter> applies as soon as something changes.
 */
export function PropertyFilterBar({
  sp,
  formId,
  clearHref,
  children,
  after,
  className = "border-y border-slate-200 bg-white px-4 py-2",
}: {
  sp: DealSearch;
  formId: string;
  clearHref: string;
  /** Shown after the deal type dropdown. */
  children?: React.ReactNode;
  /** Shown at the end of the row. */
  after?: React.ReactNode;
  className?: string;
}) {
  const count = PROPERTY_FILTER_KEYS.filter((k) => sp[k]).length;
  return (
    <div className={`flex flex-wrap items-center gap-2 text-sm ${className}`}>
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{features.propertyFields ? "Property" : "Filter"}</span>
      {features.propertyFields && (<>
      <select name="type" form={formId} defaultValue={sp.type ?? ""} aria-label="Property type" className="input w-auto">
        <option value="">Any type</option>
        {PROPERTY_TYPES.map((t) => (
          <option key={t.value} value={t.value}>{t.short}</option>
        ))}
      </select>
      <select name="beds" form={formId} defaultValue={sp.beds ?? ""} aria-label="Bedrooms" className="input w-auto">
        <option value="">Any beds</option>
        {ROOM_COUNTS.map((n) => (
          <option key={n} value={n}>{n >= 10 ? "10+" : `${roomLabel(n)}+`} beds</option>
        ))}
      </select>
      <select name="baths" form={formId} defaultValue={sp.baths ?? ""} aria-label="Bathrooms" className="input w-auto">
        <option value="">Any baths</option>
        {ROOM_COUNTS.map((n) => (
          <option key={n} value={n}>{n >= 10 ? "10+" : `${roomLabel(n)}+`} baths</option>
        ))}
      </select>
      <select name="parking" form={formId} defaultValue={sp.parking ?? ""} aria-label="Parking" className="input w-auto">
        <option value="">Any parking</option>
        <option value="yes">Parking</option>
        <option value="no">No parking</option>
      </select>
      <select name="furn" form={formId} defaultValue={sp.furn ?? ""} aria-label="Furnishing" className="input w-auto">
        <option value="">Any furnishing</option>
        {FURNISHING.map((f) => (
          <option key={f.value} value={f.value}>{f.label}</option>
        ))}
      </select>
      </>)}
      <select name="dtype" form={formId} defaultValue={sp.dtype ?? ""} aria-label="Deal type" className="input w-auto">
        <option value="">Any deal type</option>
        {DEAL_TYPES.map((t) => (
          <option key={t.value} value={t.value}>{t.label}</option>
        ))}
        <option value="none">No deal type</option>
      </select>
      {children}
      <span className="ml-2 text-slate-500">Revenue</span>
      <input name="rmin" form={formId} type="number" min="0" step="1" defaultValue={sp.rmin ?? ""} placeholder="Min $" aria-label="Projected revenue from" className="input w-28" />
      <span className="text-slate-400">–</span>
      <input name="rmax" form={formId} type="number" min="0" step="1" defaultValue={sp.rmax ?? ""} placeholder="Max $" aria-label="Projected revenue to" className="input w-28" />
      {count > 0 && (
        <Link href={clearHref} className="text-brand-700 hover:underline">
          Clear ({count})
        </Link>
      )}
      {after}
    </div>
  );
}

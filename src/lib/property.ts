import { features } from "@brand";
import { money } from "@/lib/format";

export const PROPERTY_TYPES = [
  { value: "sfh", label: "SFH (single family home)", short: "SFH" },
  { value: "duplex", label: "Duplex", short: "Duplex" },
  { value: "condo", label: "Condo", short: "Condo" },
  { value: "townhome", label: "Townhome", short: "Townhome" },
  { value: "acreage", label: "Acreage", short: "Acreage" },
  { value: "basement_suite", label: "Basement suite", short: "Basement suite" },
] as const;
export type PropertyTypeValue = (typeof PROPERTY_TYPES)[number]["value"];

export const FURNISHING = [
  { value: "furnished", label: "Furnished" },
  { value: "unfurnished", label: "Not furnished" },
  { value: "partly", label: "Partly furnished" },
] as const;
export type FurnishingValue = (typeof FURNISHING)[number]["value"];

/** 1 through 10, where 10 is shown as "10+". */
export const ROOM_COUNTS = Array.from({ length: 10 }, (_, i) => i + 1);
export const roomLabel = (n: number) => (n >= 10 ? "10+" : String(n));

/** Guests the home sleeps: 1 through 16, where 16 is shown as "16+". */
export const GUEST_COUNTS = Array.from({ length: 16 }, (_, i) => i + 1);
export const guestLabel = (n: number) => (n >= 16 ? "16+" : String(n));

export const propertyTypeLabel = (v: string | null | undefined, short = false) => {
  const t = PROPERTY_TYPES.find((p) => p.value === v);
  return t ? (short ? t.short : t.label) : null;
};
export const furnishingLabel = (v: string | null | undefined) => FURNISHING.find((f) => f.value === v)?.label ?? null;
export const parkingLabel = (v: boolean | null | undefined) => (v === true ? "Yes" : v === false ? "No" : null);

/** "$250,000 – $300,000", or one figure when both ends match or only one is set. */
export function revenueRange(min: string | number | null | undefined, max: string | number | null | undefined) {
  const a = money(min);
  const b = money(max);
  if (a && b) return a === b ? a : `${a} – ${b}`;
  if (a) return `${a}+`;
  if (b) return `Up to ${b}`;
  return null;
}

/** One-line summary for tiles: "SFH · 3 bd · 2 ba". */
export function propertySummary(d: {
  propertyType?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
}) {
  if (!features.propertyFields) return "";
  return [
    propertyTypeLabel(d.propertyType, true),
    d.bedrooms ? `${roomLabel(d.bedrooms)} bd` : null,
    d.bathrooms ? `${roomLabel(d.bathrooms)} ba` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

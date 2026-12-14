import { resolveDatePreset } from "@/lib/date-ranges";
import { DEAL_TYPES } from "@/lib/goals";
import { FURNISHING, PROPERTY_TYPES } from "@/lib/property";

/** URL search params shared by the Deals board and the Won deals page. */
export type DealSearch = {
  view?: string;
  stage?: string;
  owner?: string;
  q?: string;
  all?: string;
  type?: string;
  beds?: string;
  baths?: string;
  parking?: string;
  furn?: string;
  rmin?: string;
  rmax?: string;
  dtype?: string;
  won?: string;
  created?: string;
  cfrom?: string;
  cto?: string;
  deal?: string;
  /** Closed deals page order: date-desc (default), date-asc, price-desc, price-asc. */
  sort?: string;
};

const num = (v: string | undefined) => {
  const n = v ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Turn the URL params into getBoardDeals filters. */
export function dealFiltersFrom(sp: DealSearch) {
  const createdRange = resolveDatePreset(sp.created, { from: sp.cfrom, to: sp.cto });
  return {
    ownerId: sp.owner || undefined,
    q: sp.q || undefined,
    propertyType: PROPERTY_TYPES.some((t) => t.value === sp.type) ? sp.type : undefined,
    beds: num(sp.beds),
    baths: num(sp.baths),
    parking: sp.parking === "yes" ? true : sp.parking === "no" ? false : undefined,
    furnishing: FURNISHING.some((f) => f.value === sp.furn) ? sp.furn : undefined,
    wonOnly: sp.won === "1",
    dealType: sp.dtype === "none" || DEAL_TYPES.some((t) => t.value === sp.dtype) ? sp.dtype : undefined,
    revenueFrom: num(sp.rmin),
    revenueTo: num(sp.rmax),
    createdFrom: createdRange?.start,
    createdTo: createdRange?.end,
  };
}

export const PROPERTY_FILTER_KEYS = ["type", "beds", "baths", "parking", "furn", "rmin", "rmax", "dtype"] as const;

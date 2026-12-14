/**
 * The People page "Filters" panel: a list of rules (Tags, Deal stage, Source). Every rule must match, so
 * two Tags rules ("include seller" + "include wealthy walls") find people with both tags, while one rule
 * with several tags ("include any" seller, wealthy walls) finds people with either.
 *
 * Kept in the URL as f=field:mode:v1,v2;field:mode:v1 (each value URI-encoded). Source uses NONE for
 * "<unspecified>".
 */
export const TAG_MODES = [
  { key: "notempty", label: "are not empty" },
  { key: "any", label: "include any" },
  { key: "all", label: "include all" },
  { key: "none", label: "exclude any" },
  { key: "empty", label: "are empty" },
] as const;

export const DEAL_STAGE_MODES = [
  { key: "notempty", label: "is not empty" },
  { key: "include", label: "include" },
  { key: "exclude", label: "exclude" },
  { key: "empty", label: "is empty" },
] as const;

export const SOURCE_MODES = [
  { key: "include", label: "include" },
  { key: "exclude", label: "exclude" },
] as const;

export const FIELDS = [
  { key: "tags", label: "Tags", modes: TAG_MODES },
  { key: "ds", label: "Deal stage", modes: DEAL_STAGE_MODES },
  { key: "src", label: "Source", modes: SOURCE_MODES },
] as const;

export type FilterField = (typeof FIELDS)[number]["key"];
export type FilterRule = { field: FilterField; mode?: string; values: string[] };
export type PeopleFilters = { rules: FilterRule[] };

export const NONE = "__none__";

/** URL params the panel owns (f, plus the older one-rule-per-field params, still read). */
export const FILTER_PARAMS = ["f", "tagMode", "tags", "dsMode", "ds", "srcMode", "src"] as const;

const VALUE_MODES = new Set(["any", "all", "none", "include", "exclude"]);
export const needsValues = (mode?: string) => !!mode && VALUE_MODES.has(mode);

const modesFor = (field: FilterField) => FIELDS.find((f) => f.key === field)!.modes as readonly { key: string; label: string }[];
const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

function cleanRule(field: string, mode: string | undefined, values: string[]): FilterRule | null {
  const def = FIELDS.find((f) => f.key === field);
  if (!def) return null;
  const m = modesFor(def.key).some((x) => x.key === mode) ? mode : undefined;
  const vals = [...new Set(values.map((v) => v.trim()).filter(Boolean))].filter((v) => def.key !== "ds" || isUuid(v));
  return { field: def.key, mode: m, values: vals };
}

const split = (v?: string) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);
const decode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

export function parsePeopleFilters(sp: Partial<Record<(typeof FILTER_PARAMS)[number], string | string[]>>): PeopleFilters {
  const one = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);
  const rules: FilterRule[] = [];
  for (const part of (one(sp.f) ?? "").split(";")) {
    if (!part) continue;
    const [field = "", mode, vals = ""] = part.split(":");
    const r = cleanRule(field, mode, vals.split(",").filter(Boolean).map(decode));
    if (r) rules.push(r);
  }
  // Older links (one rule per field).
  for (const [field, mode, vals] of [["tags", sp.tagMode, sp.tags], ["ds", sp.dsMode, sp.ds], ["src", sp.srcMode, sp.src]] as const) {
    if (one(mode)) {
      const r = cleanRule(field, one(mode), split(one(vals)));
      if (r) rules.push(r);
    }
  }
  return { rules };
}

/** A rule narrows the list once it has a mode, and values when the mode needs them. */
export const isActive = (r: FilterRule) => !!r.mode && (!needsValues(r.mode) || r.values.length > 0);

export const filterCount = (f: PeopleFilters) => f.rules.filter(isActive).length;

/** The f= URL value for a filter state (empty rules left out), or undefined. */
export function filtersToParam(f: PeopleFilters): string | undefined {
  const parts = f.rules
    .filter(isActive)
    .map((r) => `${r.field}:${r.mode}:${needsValues(r.mode) ? r.values.map(encodeURIComponent).join(",") : ""}`);
  return parts.length ? parts.join(";") : undefined;
}

export const modeLabel = (field: FilterField, mode?: string) => modesFor(field).find((m) => m.key === mode)?.label;
export { modesFor };

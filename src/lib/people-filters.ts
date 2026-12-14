/**
 * The People page "Filters" panel (Tags, Deal stage, Source), kept in the URL so a filtered list can be
 * bookmarked or shared. Values are comma-separated; Source uses NONE for "<unspecified>".
 */
export const TAG_MODES = [
  { key: "notempty", label: "are not empty" },
  { key: "any", label: "include any" },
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

export const NONE = "__none__";

export type TagMode = (typeof TAG_MODES)[number]["key"];
export type DealStageMode = (typeof DEAL_STAGE_MODES)[number]["key"];
export type SourceMode = (typeof SOURCE_MODES)[number]["key"];

export type PeopleFilters = {
  tagMode?: TagMode;
  tags: string[];
  dsMode?: DealStageMode;
  ds: string[];
  srcMode?: SourceMode;
  src: string[];
};

/** URL params used by the panel. */
export const FILTER_PARAMS = ["tagMode", "tags", "dsMode", "ds", "srcMode", "src"] as const;

const list = (v?: string) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);
const pick = <T extends string>(v: string | undefined, modes: readonly { key: T }[]) => modes.find((m) => m.key === v)?.key;

export function parsePeopleFilters(sp: Partial<Record<(typeof FILTER_PARAMS)[number], string>>): PeopleFilters {
  return {
    tagMode: pick(sp.tagMode, TAG_MODES),
    tags: list(sp.tags),
    dsMode: pick(sp.dsMode, DEAL_STAGE_MODES),
    ds: list(sp.ds).filter((id) => /^[0-9a-f-]{36}$/i.test(id)),
    srcMode: pick(sp.srcMode, SOURCE_MODES),
    src: list(sp.src),
  };
}

const needsValues = (m?: string) => m === "any" || m === "none" || m === "include" || m === "exclude";

/** Only filters that will actually narrow the list (a mode that needs values but has none is ignored). */
export function activeFilters(f: PeopleFilters) {
  return {
    tags: !!f.tagMode && (!needsValues(f.tagMode) || f.tags.length > 0),
    ds: !!f.dsMode && (!needsValues(f.dsMode) || f.ds.length > 0),
    src: !!f.srcMode && f.src.length > 0,
  };
}

export function filterCount(f: PeopleFilters) {
  return Object.values(activeFilters(f)).filter(Boolean).length;
}

/** URL params for a filter state (empty ones left out). */
export function filtersToParams(f: PeopleFilters): Record<(typeof FILTER_PARAMS)[number], string | undefined> {
  const a = activeFilters(f);
  return {
    tagMode: a.tags ? f.tagMode : undefined,
    tags: a.tags && needsValues(f.tagMode) ? f.tags.join(",") : undefined,
    dsMode: a.ds ? f.dsMode : undefined,
    ds: a.ds && needsValues(f.dsMode) ? f.ds.join(",") : undefined,
    srcMode: a.src ? f.srcMode : undefined,
    src: a.src ? f.src.join(",") : undefined,
  };
}

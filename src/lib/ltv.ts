import { lifetimeValue as LTV, valueTiers } from "@brand";

/**
 * Lifetime value (LTV) of a customer: projected revenue x share x years (set in brand.config.ts).
 * For a revenue range we use the middle of the range.
 */
export const LTV_RATE = LTV.share;
export const LTV_YEARS = LTV.years;

const num = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** The projected revenue figure LTV is based on: the midpoint of the range, or the one end that's set. */
export function revenueBasis(min: string | number | null | undefined, max: string | number | null | undefined) {
  const a = num(min);
  const b = num(max);
  if (a !== null && b !== null) return (a + b) / 2;
  return a ?? b;
}

export function lifetimeValue(min: string | number | null | undefined, max: string | number | null | undefined) {
  const basis = revenueBasis(min, max);
  return basis === null ? null : Math.round(basis * LTV_RATE * LTV_YEARS);
}

/** Dashboard weighting: how much of a deal's LTV counts, by pipeline stage (brand.config.ts). */
export const LTV_TIERS = valueTiers;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The tier a stage label belongs to, or null if it isn't counted (e.g. no-shows and lost stages). */
export function ltvTierFor(stageLabel: string) {
  const n = norm(stageLabel);
  return LTV_TIERS.find((t) => t.stages.some((s) => norm(s) === n)) ?? null;
}

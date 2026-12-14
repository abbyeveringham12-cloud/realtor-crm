import { dealTypes, growthGoal } from "@brand";

/** Deal type: which growth goal a won deal counts toward (labels in brand.config.ts). */
export const DEAL_TYPES = dealTypes;
/** Deal type colours (blue sellers, red buyers): the growth goal tracker and the Closed deals tiles. */
export const DEAL_TYPE_COLORS = { inbound: "#db2777", outbound: "#2563eb" } as const;

/**
 * The four closed categories the growth goal counts: Sellers/Buyers pipeline × Residential/Commercial
 * closed stage. Sellers are blue and Buyers red; the darker shade is Commercial.
 */
export const CLOSED_CATEGORIES = [
  { key: "sellerRes", type: "outbound", pipeline: "sellers", label: "Sellers · Residential", color: "#2563eb", tint: "#eff6ff" },
  { key: "sellerCom", type: "outbound", pipeline: "sellers", label: "Sellers · Commercial", color: "#1e3a8a", tint: "#e0e7ff" },
  { key: "buyerRes", type: "inbound", pipeline: "buyers", label: "Buyers · Residential", color: "#db2777", tint: "#fdf2f8" },
  { key: "buyerCom", type: "inbound", pipeline: "buyers", label: "Buyers · Commercial", color: "#9d174d", tint: "#fce7f3" },
] as const;

export type ClosedCategoryKey = (typeof CLOSED_CATEGORIES)[number]["key"];

/** Which closed category a won stage belongs to: its pipeline, and "commer…" in the label means Commercial. */
export function closedCategory(pipeline: string | null | undefined, label: string): (typeof CLOSED_CATEGORIES)[number] | null {
  const commercial = /commer/i.test(label);
  const key = pipeline === "sellers" ? (commercial ? "sellerCom" : "sellerRes") : pipeline === "buyers" ? (commercial ? "buyerCom" : "buyerRes") : null;
  return CLOSED_CATEGORIES.find((c) => c.key === key) ?? null;
}

export type DealTypeValue = (typeof DEAL_TYPES)[number]["value"];
export const dealTypeLabel = (v: string | null | undefined) => DEAL_TYPES.find((t) => t.value === v)?.label ?? null;

/** Growth goal (brand.config.ts): won deals between start and end, counted once they enter a won stage. */
export const GROWTH_GOAL = growthGoal as { start: string; end: string; total: number; byType: Record<DealTypeValue, number>; label: string };

/** Where the count should be today if deals were won at a steady pace from start to end. */
export function paceTarget(now = new Date()) {
  const start = new Date(`${GROWTH_GOAL.start}T00:00:00`).getTime();
  const end = new Date(`${GROWTH_GOAL.end}T23:59:59`).getTime();
  const f = Math.min(1, Math.max(0, (now.getTime() - start) / (end - start)));
  return { fraction: f, target: Math.round(GROWTH_GOAL.total * f) };
}

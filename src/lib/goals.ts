import { dealTypes, growthGoal } from "@brand";

/** Deal type: which growth goal a won deal counts toward (labels in brand.config.ts). */
export const DEAL_TYPES = dealTypes;
/** Deal type colours: the growth goal tracker and the Won deals tiles. */
export const DEAL_TYPE_COLORS = { inbound: "#db2777", outbound: "#2563eb" } as const;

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

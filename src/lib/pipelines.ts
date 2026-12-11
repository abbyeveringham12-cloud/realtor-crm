/** The Deals board tabs. Each stage belongs to one (stages.pipeline). */
export const PIPELINES = [
  { key: "buyers", label: "Buyers", dealType: "inbound" },
  { key: "sellers", label: "Sellers", dealType: "outbound" },
  { key: "ndas", label: "NDAs", dealType: null },
] as const;

export type PipelineKey = (typeof PIPELINES)[number]["key"];

export const pipelineKey = (v: string | null | undefined): PipelineKey =>
  PIPELINES.some((p) => p.key === v) ? (v as PipelineKey) : "buyers";

export const pipelineLabel = (v: string | null | undefined) => PIPELINES.find((p) => p.key === v)?.label ?? "Buyers";

/** Growth-goal deal type a deal gets from its pipeline (buyers count as Buyer deals, sellers as Seller deals). */
export const dealTypeForPipeline = (v: string | null | undefined): "inbound" | "outbound" | null =>
  PIPELINES.find((p) => p.key === v)?.dealType ?? null;

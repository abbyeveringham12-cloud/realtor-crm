import { pipeline } from "@brand";

/**
 * The starting pipeline, in board order (edit it in brand.config.ts).
 * `hubspotStageId` is a stable key used so re-running the seed updates stages instead of duplicating them
 * (it also holds HubSpot's stage id if you import from HubSpot).
 * Dead-end stages are `hidden` so the board stays readable; toggle "Show closed stages" to see them.
 */
export const DEFAULT_STAGES = pipeline.map(({ key, ...s }) => ({ ...s, hubspotStageId: key }));

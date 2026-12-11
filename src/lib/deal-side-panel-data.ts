import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import type { DealSidePanelData } from "@/components/deal-side-panel";
import { fullName } from "@/lib/format";
import { getDeal, getTimeline } from "@/lib/queries";
import { recordContext } from "@/lib/record-context";
import { toTimelineItems } from "@/lib/timeline";
import { pipelineLabel } from "@/lib/pipelines";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Everything the deal side panel (Deals board, Won deals) shows for one deal. */
export async function loadSidePanel(dealId: string, stages: { id: string; label: string; pipeline?: string }[], users: { id: string; name: string }[]): Promise<DealSidePanelData | null> {
  const row = await getDeal(dealId);
  if (!row) return null;
  const { deal, contact, stage } = row;
  const [timeline, contactOptions, ctx] = await Promise.all([
    getTimeline({ dealId, contactId: deal.contactId }),
    db
      .select({ id: schema.contacts.id, firstName: schema.contacts.firstName, lastName: schema.contacts.lastName, email: schema.contacts.email })
      .from(schema.contacts)
      .orderBy(asc(schema.contacts.firstName)),
    recordContext({ contact, deals: [{ id: deal.id, name: deal.name }], dealId }),
  ]);
  return {
    deal,
    stageLabel: `${pipelineLabel(stage.pipeline)} › ${stage.label}`,
    stages: stages.map((s) => ({ id: s.id, label: s.label, pipeline: s.pipeline })),
    users: users.map((u) => ({ id: u.id, name: u.name })),
    contacts: contactOptions.map((c) => ({ id: c.id, label: fullName(c) })),
    items: toTimelineItems(timeline),
    ctx,
  };
}

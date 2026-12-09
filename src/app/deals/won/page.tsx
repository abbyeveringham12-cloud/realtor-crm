import Link from "next/link";
import type { BoardTile } from "@/components/board";
import { AutoFilter } from "@/components/auto-filter";
import { GrowthGoal } from "@/components/growth-goal";
import { LiveSearch } from "@/components/live-search";
import { PropertyFilterBar } from "@/components/property-filter-bar";
import { WonGrid } from "@/components/won-grid";
import { dealFiltersFrom, type DealSearch } from "@/lib/deal-filters";
import { loadSidePanel, UUID } from "@/lib/deal-side-panel-data";
import { DEAL_TYPE_COLORS, GROWTH_GOAL, dealTypeLabel } from "@/lib/goals";
import { getBoardDeals, getStages, getUsers, growthGoalStats } from "@/lib/queries";

export const dynamic = "force-dynamic";

/** Won deals: the growth goal tracker, the property filters, and every won deal as a colour-coded tile. */
export default async function WonDealsPage({ searchParams }: { searchParams: Promise<DealSearch> }) {
  const sp = await searchParams;
  const [stages, deals, users, goal] = await Promise.all([
    getStages(),
    getBoardDeals({ ...dealFiltersFrom(sp), wonOnly: true }),
    getUsers(),
    growthGoalStats(GROWTH_GOAL.start),
  ]);
  const panel = sp.deal && UUID.test(sp.deal) ? await loadSidePanel(sp.deal, stages, users) : null;
  // Most recently won first.
  const tiles: BoardTile[] = deals
    .map((d) => ({
      ...d,
      stageEnteredAt: new Date(d.stageEnteredAt).toISOString(),
      createdAt: new Date(d.createdAt).toISOString(),
      lastContacted: d.lastContacted ? new Date(d.lastContacted).toISOString() : null,
      nextTaskDue: d.nextTaskDue ? new Date(d.nextTaskDue).toISOString() : null,
    }))
    .sort((a, b) => b.stageEnteredAt.localeCompare(a.stageEnteredAt));
  const href = (patch: Partial<DealSearch>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, deal: undefined, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/deals/won${p.size ? `?${p}` : ""}`;
  };
  const count = (t: string) => tiles.filter((d) => d.dealType === t).length;

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 px-4 pb-6 pt-4">
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold">Won deals</h1>
          <span className="text-sm text-slate-500">{tiles.length} total</span>
          <Link href="/deals" className="text-sm text-brand-700 hover:underline">All deals →</Link>
        </div>
        <div className="font-inter">
          <GrowthGoal stats={goal} />
        </div>
      </div>

      <div>
        <form id="won-filters" className="hidden" action="/deals/won" />
        <AutoFilter formId="won-filters" />
        <PropertyFilterBar
          sp={sp}
          formId="won-filters"
          clearHref={href({ type: undefined, beds: undefined, baths: undefined, parking: undefined, furn: undefined, rmin: undefined, rmax: undefined, dtype: undefined })}
          className="card px-4 py-2.5"
          after={<LiveSearch defaultValue={sp.q ?? ""} placeholder="Search won deals" className="input ml-auto w-48" />}
        />
      </div>

      <div>
        <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm" style={{ background: DEAL_TYPE_COLORS.outbound }} /> {dealTypeLabel("outbound")} ({count("outbound")})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm" style={{ background: DEAL_TYPE_COLORS.inbound }} /> {dealTypeLabel("inbound")} ({count("inbound")})
          </span>
          {tiles.length - count("outbound") - count("inbound") > 0 && (
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded-sm bg-slate-300" /> No deal type ({tiles.length - count("outbound") - count("inbound")})
            </span>
          )}
        </div>
        <WonGrid deals={tiles} panel={panel} />
      </div>
    </div>
  );
}

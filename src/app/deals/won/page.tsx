import Link from "next/link";
import type { BoardTile } from "@/components/board";
import { toBoardTiles } from "@/lib/board-tiles";
import { AutoFilter } from "@/components/auto-filter";
import { GrowthGoal } from "@/components/growth-goal";
import { LiveSearch } from "@/components/live-search";
import { PropertyFilterBar } from "@/components/property-filter-bar";
import { WonGrid } from "@/components/won-grid";
import { dealFiltersFrom, type DealSearch } from "@/lib/deal-filters";
import { loadSidePanel, UUID } from "@/lib/deal-side-panel-data";
import { CLOSED_CATEGORIES, GROWTH_GOAL, closedCategory, type ClosedCategoryKey } from "@/lib/goals";
import { getBoardDeals, getStages, getUsers, growthGoalStats } from "@/lib/queries";

export const dynamic = "force-dynamic";

/** Closed deals: the growth goal tracker, the property filters, and every won deal as a colour-coded tile. */
export default async function WonDealsPage({ searchParams }: { searchParams: Promise<DealSearch> }) {
  const sp = await searchParams;
  const [stages, deals, users, goal] = await Promise.all([
    getStages(),
    getBoardDeals({ ...dealFiltersFrom(sp), wonOnly: true }),
    getUsers(),
    growthGoalStats(GROWTH_GOAL.start),
  ]);
  const panel = sp.deal && UUID.test(sp.deal) ? await loadSidePanel(sp.deal, stages, users) : null;
  // Sort by closed date (close date, else when it entered the closed stage) or purchase price; newest first by default.
  const closedAt = (d: BoardTile) => d.closeDate ?? d.stageEnteredAt;
  const price = (d: BoardTile) => (d.price != null && d.price !== "" ? Number(d.price) : null);
  const byPrice = (dir: 1 | -1) => (a: BoardTile, b: BoardTile) => {
    const pa = price(a), pb = price(b);
    if (pa == null || pb == null) return pa == null && pb == null ? closedAt(b).localeCompare(closedAt(a)) : pa == null ? 1 : -1; // no price last
    return (pa - pb) * dir;
  };
  const sorters: Record<string, (a: BoardTile, b: BoardTile) => number> = {
    "date-desc": (a, b) => closedAt(b).localeCompare(closedAt(a)),
    "date-asc": (a, b) => closedAt(a).localeCompare(closedAt(b)),
    "price-desc": byPrice(-1),
    "price-asc": byPrice(1),
  };
  const sort = sp.sort && sorters[sp.sort] ? sp.sort : "date-desc";
  const tiles: BoardTile[] = toBoardTiles(deals).sort(sorters[sort]);
  const href = (patch: Partial<DealSearch>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, deal: undefined, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/deals/won${p.size ? `?${p}` : ""}`;
  };
  // Each tile's closed category comes from its stage (Sellers/Buyers × Residential/Commercial).
  const categoryOf: Record<string, ClosedCategoryKey> = {};
  for (const st of stages) {
    const c = st.kind === "won" ? closedCategory(st.pipeline, st.label) : null;
    if (c) categoryOf[st.id] = c.key;
  }
  const count = (k: ClosedCategoryKey) => tiles.filter((d) => categoryOf[d.stageId] === k).length;
  const other = tiles.filter((d) => !categoryOf[d.stageId]).length;

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 px-4 pb-6 pt-4">
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold">Closed deals</h1>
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
          after={
            <>
              <select name="sort" form="won-filters" defaultValue={sort} aria-label="Sort" className="input ml-auto w-auto">
                <option value="date-desc">Closed date: newest first</option>
                <option value="date-asc">Closed date: oldest first</option>
                <option value="price-desc">Purchase price: highest first</option>
                <option value="price-asc">Purchase price: lowest first</option>
              </select>
              <LiveSearch defaultValue={sp.q ?? ""} placeholder="Search closed deals" className="input w-48" />
            </>
          }
        />
      </div>

      <div>
        <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
          {CLOSED_CATEGORIES.map((c) => (
            <span key={c.key} className="flex items-center gap-1.5">
              <span className="size-3 rounded-sm" style={{ background: c.color }} /> {c.label} ({count(c.key)})
            </span>
          ))}
          {other > 0 && (
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded-sm bg-slate-300" /> Other ({other})
            </span>
          )}
        </div>
        <WonGrid deals={tiles} panel={panel} categoryOf={categoryOf} />
      </div>
    </div>
  );
}

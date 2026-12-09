import { features } from "@brand";
import Link from "next/link";
import clsx from "clsx";
import { Board, type BoardTile } from "@/components/board";
import { getBoardDeals, getStages, getUsers } from "@/lib/queries";
import { loadSidePanel, UUID } from "@/lib/deal-side-panel-data";
import { dealFiltersFrom, type DealSearch } from "@/lib/deal-filters";
import { AutoFilter } from "@/components/auto-filter";
import { PropertyFilterBar } from "@/components/property-filter-bar";
import { daysSince, fullName, hubspotDate, money, relative } from "@/lib/format";
import { DatePresetFilter } from "@/components/date-preset-filter";
import { HScroll } from "@/components/h-scroll";
import { dealTypeLabel } from "@/lib/goals";
import { lifetimeValue } from "@/lib/ltv";
import { propertySummary, revenueRange } from "@/lib/property";
import { LiveSearch } from "@/components/live-search";

export const dynamic = "force-dynamic";

export default async function DealsPage({ searchParams }: { searchParams: Promise<DealSearch> }) {
  const sp = await searchParams;
  const view = sp.view === "list" ? "list" : "board";
  const showHidden = sp.all === "1";
  const [stages, deals, users] = await Promise.all([
    getStages(),
    getBoardDeals(dealFiltersFrom(sp)),
    getUsers(),
  ]);
  const panel = view === "board" && sp.deal && UUID.test(sp.deal) ? await loadSidePanel(sp.deal, stages, users) : null;
  const tiles: BoardTile[] = deals.map((d) => ({
    ...d,
    stageEnteredAt: new Date(d.stageEnteredAt).toISOString(),
    createdAt: new Date(d.createdAt).toISOString(),
    lastContacted: d.lastContacted ? new Date(d.lastContacted).toISOString() : null,
    nextTaskDue: d.nextTaskDue ? new Date(d.nextTaskDue).toISOString() : null,
  }));
  const hiddenCount = stages.filter((s) => s.hidden).length;
  const href = (patch: Partial<DealSearch>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, deal: undefined, stage: undefined, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/deals${p.size ? `?${p}` : ""}`;
  };
  const stageLabel = new Map(stages.map((s) => [s.id, s.label]));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <h1 className="text-lg font-semibold">Deals</h1>
        <span className="text-sm text-slate-500">{deals.length} total</span>
        <div className="ml-4 flex overflow-hidden rounded-md border border-slate-300 text-sm">
          <Link href={href({ view: undefined })} className={clsx("px-3 py-1", view === "board" ? "bg-brand-navy text-white" : "bg-white")}>
            Board
          </Link>
          <Link href={href({ view: "list" })} className={clsx("px-3 py-1", view === "list" ? "bg-brand-navy text-white" : "bg-white")}>
            List
          </Link>
        </div>
        <form id="deal-filters" className="flex flex-wrap items-center gap-2" action="/deals">
          {view === "list" && <input type="hidden" name="view" value="list" />}
          {showHidden && <input type="hidden" name="all" value="1" />}
          {sp.won === "1" && <input type="hidden" name="won" value="1" />}
          <select name="owner" defaultValue={sp.owner ?? ""} className="input w-40">
            <option value="">All owners</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <DatePresetFilter
            form="deal-filters"
            label="Create date"
            name="created"
            fromName="cfrom"
            toName="cto"
            value={sp.created}
            from={sp.cfrom}
            to={sp.cto}
          />
          <LiveSearch defaultValue={sp.q ?? ""} placeholder="Search deals, contacts or address" className="input w-full sm:w-52" />
        </form>
        <AutoFilter formId="deal-filters" />
        {sp.created && (
          <Link href={href({ created: undefined, cfrom: undefined, cto: undefined })} className="text-sm text-brand-700 hover:underline">
            Clear date
          </Link>
        )}
        {view === "board" && hiddenCount > 0 && (
          <Link href={href({ all: showHidden ? undefined : "1" })} className="text-sm text-brand-700 hover:underline">
            {showHidden ? "Hide closed stages" : `Show ${hiddenCount} closed stages`}
          </Link>
        )}
        {view === "board" && (
          <Link href={href({ stage: "new" })} scroll={false} className="btn-secondary ml-auto">
            + Add stage
          </Link>
        )}
        <Link href="/deals/new" className={view === "board" ? "btn-primary" : "btn-primary ml-auto"}>
          Create deal
        </Link>
      </div>

      <PropertyFilterBar
        sp={sp}
        formId="deal-filters"
        clearHref={href({ type: undefined, beds: undefined, baths: undefined, parking: undefined, furn: undefined, rmin: undefined, rmax: undefined, dtype: undefined })}
      >
        {sp.won === "1" && (
          <Link href={href({ won: undefined })} className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100">
            Won deals only ×
          </Link>
        )}
      </PropertyFilterBar>

      {view === "board" ? (
        <Board stages={stages} deals={tiles} showHidden={showHidden} panel={panel} />
      ) : (
        <div className="px-4 pb-6">
          <div className="card">
            <HScroll>
            <table className="w-full min-w-[1200px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Deal</th>
                  <th className="px-3 py-2">Contact</th>
                  <th className="px-3 py-2">Stage</th>
                  <th className="px-3 py-2">Deal type</th>
                  <th className="px-3 py-2">Created</th>
                  <th className="px-3 py-2">Days in stage</th>
                  <th className="px-3 py-2">Last contact</th>
                  <th className="px-3 py-2">Projected revenue</th>
                  <th className="px-3 py-2">Lifetime value</th>
                  <th className="px-3 py-2">{features.propertyFields ? "Property" : "Address"}</th>
                  <th className="px-3 py-2">Address</th>
                  <th className="px-3 py-2">Owner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tiles.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2">
                      <Link href={`/deals/${d.id}`} className="font-medium text-brand-700 hover:underline">
                        {d.name}
                      </Link>
                    </td>
                    <td className="px-3 py-2">
                      {d.contactFirst || d.contactLast || d.contactEmail
                        ? fullName({ firstName: d.contactFirst, lastName: d.contactLast, email: d.contactEmail })
                        : "—"}
                    </td>
                    <td className="px-3 py-2">{stageLabel.get(d.stageId)}</td>
                    <td className="px-3 py-2">{dealTypeLabel(d.dealType) ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2" suppressHydrationWarning>{hubspotDate(d.createdAt)}</td>
                    <td className="px-3 py-2">{daysSince(d.stageEnteredAt)}</td>
                    <td className="px-3 py-2">{relative(d.lastContacted)}</td>
                    <td className="px-3 py-2">{revenueRange(d.revenueMin, d.revenueMax) ?? "—"}</td>
                    <td className="px-3 py-2">{money(lifetimeValue(d.revenueMin, d.revenueMax)) ?? "—"}</td>
                    <td className="px-3 py-2">{(features.propertyFields ? propertySummary(d) : d.address) || "—"}</td>
                    <td className="max-w-56 truncate px-3 py-2" title={d.address ?? undefined}>{d.address ?? "—"}</td>
                    <td className="px-3 py-2">{d.ownerName ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </HScroll>
          </div>
        </div>
      )}
    </div>
  );
}

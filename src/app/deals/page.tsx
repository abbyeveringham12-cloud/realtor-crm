import Link from "next/link";
import clsx from "clsx";
import { Board } from "@/components/board";
import { getBoardDeals, getStages, getUsers } from "@/lib/queries";
import { loadSidePanel, UUID } from "@/lib/deal-side-panel-data";
import { dealFiltersFrom, type DealSearch } from "@/lib/deal-filters";
import { AutoFilter } from "@/components/auto-filter";
import { money } from "@/lib/format";
import { HScroll } from "@/components/h-scroll";
import { LiveSearch } from "@/components/live-search";
import { PIPELINES, pipelineKey } from "@/lib/pipelines";
import { toBoardTiles } from "@/lib/board-tiles";
import { Avatar } from "@/components/avatar";

export const dynamic = "force-dynamic";

export default async function DealsPage({ searchParams }: { searchParams: Promise<DealSearch & { p?: string }> }) {
  const sp = await searchParams;
  const view = sp.view === "list" ? "list" : "board";
  const showHidden = sp.all === "1";
  const pipeline = pipelineKey(sp.p);
  const [allStages, deals, users] = await Promise.all([getStages(), getBoardDeals(dealFiltersFrom(sp)), getUsers()]);
  const stages = allStages.filter((s) => s.pipeline === pipeline);
  const stageIds = new Set(stages.map((s) => s.id));
  const panel = view === "board" && sp.deal && UUID.test(sp.deal) ? await loadSidePanel(sp.deal, allStages, users) : null;
  const tiles = toBoardTiles(deals.filter((d) => stageIds.has(d.stageId)));
  const hiddenCount = stages.filter((s) => s.hidden).length;
  const href = (patch: Partial<DealSearch & { p?: string }>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, deal: undefined, stage: undefined, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/deals${p.size ? `?${p}` : ""}`;
  };
  const stageLabel = new Map(stages.map((s) => [s.id, s.label]));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-200 bg-white px-4">
        <nav className="flex items-center gap-6" aria-label="Pipelines">
          {PIPELINES.map((p) => (
            <Link key={p.key} href={href({ p: p.key === "buyers" ? undefined : p.key, all: undefined })} className={pipeline === p.key ? "subtab-on py-3" : "subtab py-3"}>
              {p.label}
            </Link>
          ))}
          <Link href={href({ stage: "new" })} scroll={false} className="text-slate-400 hover:text-slate-700" title="Add a stage" aria-label="Add a stage">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" /></svg>
          </Link>
        </nav>
        <form id="deal-filters" className="ml-auto flex flex-wrap items-center gap-2 py-2" action="/deals">
          {sp.p && <input type="hidden" name="p" value={sp.p} />}
          {view === "list" && <input type="hidden" name="view" value="list" />}
          {showHidden && <input type="hidden" name="all" value="1" />}
          <LiveSearch defaultValue={sp.q ?? ""} placeholder="Search deals or people" className="input w-full sm:w-52" />
          <select name="owner" defaultValue={sp.owner ?? ""} className="input w-36">
            <option value="">Everyone</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        </form>
        <AutoFilter formId="deal-filters" />
        <div className="flex items-center gap-2 py-2">
          <Link href="/deals/won" className="btn-secondary">Deal reporting</Link>
          <div className="flex overflow-hidden rounded-md border border-slate-300 text-sm">
            <Link href={href({ view: undefined })} className={clsx("px-3 py-1", view === "board" ? "bg-brand-600 text-white" : "bg-white")}>Board</Link>
            <Link href={href({ view: "list" })} className={clsx("px-3 py-1", view === "list" ? "bg-brand-600 text-white" : "bg-white")}>List</Link>
          </div>
          {stages[0] && <Link href={`/deals/new?stage=${stages[0].id}`} className="btn-primary">+ Deal</Link>}
        </div>
      </div>
      {view === "board" && hiddenCount > 0 && (
        <div className="px-4 pt-2 text-right">
          <Link href={href({ all: showHidden ? undefined : "1" })} className="text-xs text-brand-700 hover:underline">
            {showHidden ? "Hide closed stages" : `Show ${hiddenCount} hidden stage${hiddenCount === 1 ? "" : "s"}`}
          </Link>
        </div>
      )}

      {view === "board" ? (
        <div className="pt-3">
          <Board stages={stages} deals={tiles} showHidden={showHidden} panel={panel} pipeline={pipeline} />
        </div>
      ) : (
        <div className="p-4">
          <div className="card">
            <HScroll>
              <table className="w-full min-w-[900px] text-sm">
                <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
                  <tr className="[&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                    <th>Deal</th>
                    <th>People</th>
                    <th>Stage</th>
                    <th>Price</th>
                    <th>Commission</th>
                    <th>Close date</th>
                    <th>Team</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tiles.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50 [&>td]:px-3 [&>td]:py-2">
                      <td>
                        <Link href={`/deals/${d.id}`} className="font-medium text-brand-700 hover:underline">{d.name}</Link>
                      </td>
                      <td>
                        <span className="flex gap-1">{(d.people ?? []).map((p, i) => <Avatar key={i} name={p.name} src={p.src} size={24} />)}</span>
                      </td>
                      <td>{stageLabel.get(d.stageId)}</td>
                      <td className="text-[#2e9e5b]">{money(d.price) ?? "—"}</td>
                      <td>{money(d.revenueMax ?? d.revenueMin) ?? "—"}</td>
                      <td className="whitespace-nowrap">{d.closeDate ? new Date(d.closeDate).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }) : "—"}</td>
                      <td>{d.owner?.name ?? "—"}</td>
                    </tr>
                  ))}
                  {tiles.length === 0 && (
                    <tr><td colSpan={7} className="py-10 text-center text-slate-500">No deals here yet.</td></tr>
                  )}
                </tbody>
              </table>
            </HScroll>
          </div>
        </div>
      )}
    </div>
  );
}

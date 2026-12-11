import { lifetimeValue as LTV_CFG } from "@brand";

const LTV_SUMMARY =
  LTV_CFG.share === 1 && LTV_CFG.years === 1
    ? "projected revenue"
    : `${Math.round(LTV_CFG.share * 1000) / 10}% of projected revenue × ${LTV_CFG.years} ${LTV_CFG.years === 1 ? "year" : "years"}`;
import { DashboardTop } from "@/components/dashboard-top";
import { money } from "@/lib/format";
import { LTV_RATE, LTV_TIERS, LTV_YEARS, ltvTierFor } from "@/lib/ltv";
import { GrowthGoal } from "@/components/growth-goal";
import { GROWTH_GOAL } from "@/lib/goals";
import { dashboardStats, growthGoalStats, openTasks } from "@/lib/queries";
import { fullName, relative } from "@/lib/format";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const me = await currentUser();
  // Open tasks is the signed-in person's own count (an unknown user gets a count of nobody's).
  const myId = me?.id ?? "00000000-0000-0000-0000-000000000000";
  const [{ byStage, byMonth, totals, revenueByStage }, goal, myTasks] = await Promise.all([dashboardStats(myId), growthGoalStats(GROWTH_GOAL.start), openTasks(myId)]);
  const now = Date.now();
  // Top 5 of my open tasks: openTasks already sorts high priority first, then soonest due.
  const tasks = myTasks.slice(0, 5).map(({ task, contactFirst, contactLast, contactEmail, dealName }) => ({
    id: task.id,
    title: task.subject || task.body || "Task",
    about: [task.contactId ? fullName({ firstName: contactFirst, lastName: contactLast, email: contactEmail }) : null, dealName].filter(Boolean).join(" · ") || null,
    due: task.dueAt ? relative(task.dueAt) : "No due date",
    overdue: !!task.dueAt && task.dueAt.getTime() < now,
    high: task.priority === "high",
    href: task.dealId ? `/deals/${task.dealId}` : task.contactId ? `/contacts/${task.contactId}` : "/tasks",
  }));
  const taskSummary = `${totals?.openTasks ?? 0} open · ${totals?.overdueTasks ?? 0} overdue`;
  // Lifetime value per tier: full LTV of the deals in those stages, then the tier's share of it.
  const tiers = LTV_TIERS.map((t) => ({ ...t, deals: 0, fullLtv: 0, stageRows: [] as { label: string; deals: number; ltv: number }[] }));
  for (const r of revenueByStage) {
    const tier = ltvTierFor(r.label);
    if (!tier) continue;
    const row = tiers.find((t) => t.weight === tier.weight)!;
    const ltv = (Number(r.revenue) || 0) * LTV_RATE * LTV_YEARS;
    row.deals += r.deals;
    row.fullLtv += ltv;
    row.stageRows.push({ label: r.label, deals: r.deals, ltv });
  }
  const weightedTotal = tiers.reduce((n, t) => n + t.fullLtv * t.weight, 0);
  const open = byStage.filter((s) => s.kind === "open" && !s.hidden);
  const maxStage = Math.max(1, ...byStage.map((s) => s.count));
  const maxMonth = Math.max(1, ...byMonth.map((m) => m.count));
  const won = byStage.filter((s) => s.kind === "won").reduce((n, s) => n + s.count, 0);
  const stats = [
    { label: "Contacts", value: totals?.contacts ?? 0, href: "/contacts" },
    { label: "Open deals", value: open.reduce((n, s) => n + s.count, 0), href: "/deals" },
    { label: "Won deals", value: won, href: "/deals/won" },
  ];
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <h1 className="text-[22px] font-bold">Dashboard</h1>
      <DashboardTop stats={stats} tasks={tasks} taskSummary={taskSummary} />
      <div className="font-inter">
        <GrowthGoal stats={goal} />
      </div>
      <section className="card p-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Lifetime value in the pipeline</h2>
          <p className="text-xs text-slate-500">Lifetime value = {LTV_SUMMARY}, weighted by how far along each deal is</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tiers.map((t) => (
            <div key={t.weight} className="rounded-lg border border-slate-200 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{Math.round(t.weight * 100)}% of lifetime value</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{money(t.fullLtv * t.weight) ?? "$0"}</p>
              <p className="text-xs text-slate-500">
                {t.deals} {t.deals === 1 ? "deal" : "deals"} with revenue · {money(t.fullLtv) ?? "$0"} full lifetime value
              </p>
              <ul className="mt-2 space-y-0.5 border-t border-slate-100 pt-2 text-xs text-slate-600">
                {t.stages.map((label) => {
                  const r = t.stageRows.find((x) => x.label.toLowerCase().replace(/[^a-z0-9]/g, "") === label.toLowerCase().replace(/[^a-z0-9]/g, ""));
                  return (
                    <li key={label} className="flex justify-between gap-2">
                      <span className="truncate" title={label}>{label}</span>
                      <span className="shrink-0 tabular-nums text-slate-500">{r ? `${r.deals} · ${money(r.ltv) ?? "$0"}` : "0"}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <div className="rounded-lg border border-brand-500 bg-brand-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Total weighted lifetime value</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{money(weightedTotal) ?? "$0"}</p>
            <p className="text-xs text-slate-600">{tiers.map((t) => `${Math.round(t.weight * 100)}%`).join(" + ")} columns added together</p>
          </div>
        </div>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-3 text-sm font-semibold">Deals by stage</h2>
          <ul className="space-y-1.5">
            {byStage.map((s) => (
              <li key={s.id} className="grid grid-cols-[180px_1fr_32px] items-center gap-2 text-sm">
                <span className="truncate text-slate-600" title={s.label}>{s.label}</span>
                <span className="h-3 rounded bg-slate-100">
                  <span
                    className={s.kind === "won" ? "block h-3 rounded bg-emerald-500" : s.kind === "lost" ? "block h-3 rounded bg-slate-400" : "block h-3 rounded bg-brand-500"}
                    style={{ width: `${(s.count / maxStage) * 100}%` }}
                  />
                </span>
                <span className="text-right tabular-nums">{s.count}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="card p-4">
          <h2 className="mb-3 text-sm font-semibold">New deals per month</h2>
          <div className="flex h-48 items-end gap-2">
            {byMonth.map((m) => (
              <div key={m.month} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-xs tabular-nums text-slate-600">{m.count}</span>
                <span className="w-full rounded-t bg-brand-500" style={{ height: `${(m.count / maxMonth) * 150}px` }} />
                <span className="text-[10px] text-slate-500">
                  {new Date(`${m.month}-01T00:00:00`).toLocaleDateString("en-US", { month: "short" })}
                </span>
              </div>
            ))}
            {byMonth.length === 0 && <p className="text-sm text-slate-400">No deals yet.</p>}
          </div>
        </section>
      </div>
    </div>
  );
}

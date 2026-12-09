import Link from "next/link";
import { DEAL_TYPE_COLORS, DEAL_TYPES, GROWTH_GOAL, paceTarget } from "@/lib/goals";

type Stats = { inbound: number; outbound: number; untagged: number; total: number };

const COLORS = DEAL_TYPE_COLORS;
const pct = (n: number, d: number) => (d ? Math.min(100, (n / d) * 100) : 0);
const fmtPct = (n: number, d: number) => `${(d ? (n / d) * 100 : 0).toFixed(1)}%`;
const monthYear = (d: Date) => d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** Dashboard tracker for the growth goal: won deals by type against the targets in brand.config.ts, plus pace. */
export function GrowthGoal({ stats, now = new Date() }: { stats: Stats; now?: Date }) {
  const goal = GROWTH_GOAL.total;
  const done = stats.total;
  const remaining = Math.max(0, goal - done);
  const pace = paceTarget(now);
  const diff = done - pace.target;
  const end = new Date(`${GROWTH_GOAL.end}T00:00:00Z`);
  const monthsLeft = Math.max(1, (end.getUTCFullYear() - now.getUTCFullYear()) * 12 + end.getUTCMonth() - now.getUTCMonth() + 1);
  const perMonth = remaining / monthsLeft;

  return (
    <section className="card p-4">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Growth goal: {goal} {GROWTH_GOAL.label.toLowerCase()} by {monthYear(end)}</h2>
        <p className="text-xs text-slate-500">Counts deals moved to a won stage since {monthYear(new Date(`${GROWTH_GOAL.start}T00:00:00Z`))}</p>
      </div>

      <div className="grid items-center gap-6 lg:grid-cols-[260px_1fr]">
        <Ring stats={stats} />
        <div className="space-y-3">
          {DEAL_TYPES.map((t) => {
            const n = stats[t.value];
            const target = GROWTH_GOAL.byType[t.value];
            return (
              <div key={t.value} className="rounded-lg border border-slate-200 p-3" style={{ borderLeft: `4px solid ${COLORS[t.value]}` }}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold" style={{ color: COLORS[t.value] }}>{t.label}</p>
                    <p className="text-xs text-slate-500">{t.hint}</p>
                  </div>
                  <p className="text-right">
                    <span className="text-2xl font-semibold tabular-nums">{n}</span>
                    <span className="text-sm text-slate-500"> / {target}</span>
                  </p>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full" style={{ width: `${pct(n, target)}%`, background: COLORS[t.value] }} />
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {fmtPct(n, target)} of target · {Math.max(0, target - n)} to go · {Math.round((target / goal) * 100)}% of the total goal
                </p>
              </div>
            );
          })}
          {stats.untagged > 0 && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
              {stats.untagged} won {stats.untagged === 1 ? "deal doesn't" : "deals don't"} have a deal type yet, so {stats.untagged === 1 ? "it counts" : "they count"} toward the total but not toward either deal type.{" "}
              <Link href="/deals?view=list&won=1&dtype=none" className="font-medium underline">Tag them</Link>
            </p>
          )}
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 divide-slate-200 rounded-lg border border-slate-200 sm:grid-cols-5 sm:divide-x">
        <Stat label="Total goal" value={goal} />
        <Stat label={`${DEAL_TYPES[0].label} target`} value={GROWTH_GOAL.byType.inbound} color={COLORS.inbound} />
        <Stat label={`${DEAL_TYPES[1].label} target`} value={GROWTH_GOAL.byType.outbound} color={COLORS.outbound} />
        <Stat label="Won" value={done} color="#059669" />
        <Stat label="Remaining" value={remaining} />
      </dl>

      <PaceBar done={done} paceTarget={pace.target} paceFraction={pace.fraction} diff={diff} perMonth={perMonth} now={now} />
    </section>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div className="px-3 py-3 text-center">
      <dd className="text-2xl font-semibold tabular-nums" style={color ? { color } : undefined}>{value}</dd>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</dt>
    </div>
  );
}

/** Ring split into the inbound and outbound targets; each part fills as deals are won. */
function Ring({ stats }: { stats: Stats }) {
  const goal = GROWTH_GOAL.total;
  const r = 90;
  const c = 2 * Math.PI * r;
  const gap = 6; // px of circumference between the two parts
  const parts = DEAL_TYPES.map((t) => ({ key: t.value, target: GROWTH_GOAL.byType[t.value], n: stats[t.value] }));
  let offset = 0;
  return (
    <div className="relative mx-auto size-[240px]">
      <svg viewBox="0 0 220 220" className="size-full -rotate-90" role="img" aria-label={`${stats.total} of ${goal} won`}>
        {parts.map((p) => {
          const len = (p.target / goal) * c - gap;
          const fill = Math.min(1, p.n / p.target) * len;
          const el = (
            <g key={p.key}>
              <circle cx="110" cy="110" r={r} fill="none" stroke={COLORS[p.key]} strokeOpacity="0.15" strokeWidth="18" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} />
              <circle cx="110" cy="110" r={r} fill="none" stroke={COLORS[p.key]} strokeWidth="18" strokeLinecap="butt" strokeDasharray={`${fill} ${c - fill}`} strokeDashoffset={-offset} />
            </g>
          );
          offset += len + gap;
          return el;
        })}
        {/* Inner ring: all won, including deals without a type yet */}
        <circle cx="110" cy="110" r="66" fill="none" stroke="#e2e8f0" strokeWidth="8" />
        <circle cx="110" cy="110" r="66" fill="none" stroke="#059669" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${pct(stats.total, goal) * 2 * Math.PI * 0.66} ${2 * Math.PI * 66}`} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-4xl font-semibold tabular-nums">{stats.total}</span>
        <span className="text-sm text-slate-600">won of {goal}</span>
        <span className="text-sm font-semibold text-emerald-600">{fmtPct(stats.total, goal)} complete</span>
      </div>
    </div>
  );
}

/** Timeline from start to end: green = actual won, marker = where a steady pace would be today. */
function PaceBar({ done, paceTarget: target, paceFraction, diff, perMonth, now }: { done: number; paceTarget: number; paceFraction: number; diff: number; perMonth: number; now: Date }) {
  const goal = GROWTH_GOAL.total;
  const start = new Date(`${GROWTH_GOAL.start}T00:00:00Z`);
  const ticks = Array.from({ length: 9 }, (_, i) => {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i * 3, 1));
    return { label: monthYear(d), at: i / 8, count: Math.round((goal * i) / 8) };
  });
  const ahead = diff >= 0;
  return (
    <div className="mt-5">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Pace</h3>
        <p className="text-sm">
          <span className={ahead ? "rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700" : "rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700"}>
            {ahead ? `${diff} ahead of pace` : `${-diff} behind pace`}
          </span>
          <span className="ml-2 text-slate-500">
            Pace today is {target}. About {perMonth.toFixed(1)} a month from here hits {goal}.
          </span>
        </p>
      </div>
      <div className="relative mx-8 h-16">
        <div className="absolute inset-x-0 top-5 h-3 rounded-full bg-slate-100" />
        <div className="absolute left-0 top-5 h-3 rounded-full bg-emerald-500" style={{ width: `${pct(done, goal)}%` }} />
        {/* pace marker */}
        <div className="absolute top-1 flex -translate-x-1/2 flex-col items-center" style={{ left: `${paceFraction * 100}%` }}>
          <span className="text-[10px] font-medium text-slate-500">today</span>
          <span className="h-6 w-0.5 bg-slate-700" />
        </div>
        {ticks.map((t) => (
          <div key={t.label} className="absolute top-9 -translate-x-1/2 text-center" style={{ left: `${t.at * 100}%` }}>
            <span className="mx-auto block h-1.5 w-px bg-slate-300" />
            <span className="block whitespace-nowrap text-[10px] text-slate-500">{t.label}</span>
            <span className="block text-[10px] tabular-nums text-slate-400">{t.count}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Green is won so far ({done} of {goal}). The line marks today; a steady pace from {ticks[0]!.label} would have {target} won by now.
      </p>
    </div>
  );
}

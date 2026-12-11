"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useState } from "react";
import { DashboardCalendar } from "@/components/calendar/dashboard-calendar";

export type StatBox = { label: string; value: number; sub?: string; href: string };
export type DashTask = { id: string; title: string; about: string | null; due: string; overdue: boolean; high: boolean; href: string };

const KEY = "crm_calendar_expanded";

/**
 * Top of the dashboard. Normal: the stat boxes stacked down the left with the 3-day calendar beside them.
 * Expanded: the calendar full width (Day / Week / Month / Year) with the boxes in a row underneath.
 */
export function DashboardTop({ stats, tasks, taskSummary }: { stats: StatBox[]; tasks: DashTask[]; taskSummary: string }) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(localStorage.getItem(KEY) === "1"), []);
  const toggle = () =>
    setExpanded((x) => {
      localStorage.setItem(KEY, x ? "0" : "1");
      return !x;
    });

  const boxes = stats.map((s) => (
    <Link key={s.label} href={s.href} className="card p-4 hover:border-brand-500">
      <p className="text-xs uppercase tracking-wide text-slate-500">{s.label}</p>
      <p className="mt-1 text-2xl font-semibold">{s.value}</p>
      {s.sub && <p className="text-xs text-slate-500">{s.sub}</p>}
    </Link>
  ));
  // "My tasks due": the signed-in person's most important open tasks (high priority, then soonest due).
  const taskBox = (
    <div key="tasks" className="card col-span-2 flex min-h-0 lg:col-span-1 flex-col p-4 lg:flex-1">
      <div className="flex items-baseline gap-2">
        <p className="text-xs uppercase tracking-wide text-slate-500">My tasks due</p>
        <Link href="/tasks" className="ml-auto text-xs font-medium text-brand-700 hover:underline">All tasks →</Link>
      </div>
      <p className="text-xs text-slate-500">{taskSummary}</p>
      <ul className="mt-2 min-h-0 flex-1 divide-y divide-slate-100 overflow-hidden">
        {tasks.map((t) => (
          <li key={t.id}>
            <Link href={t.href} className="flex items-center gap-2 py-1.5 hover:text-brand-700">
              {t.high && <span className="size-2 shrink-0 rounded-full bg-red-500" title="High priority" aria-label="High priority" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{t.title}</span>
                {t.about && <span className="block truncate text-xs text-slate-500">{t.about}</span>}
              </span>
              <span className={clsx("shrink-0 text-xs", t.overdue ? "font-medium text-red-600" : "text-slate-500")}>{t.due}</span>
            </Link>
          </li>
        ))}
        {tasks.length === 0 && <li className="py-3 text-sm text-slate-400">Nothing due. Nice.</li>}
      </ul>
    </div>
  );

  if (expanded) {
    return (
      <div className="space-y-4">
        <DashboardCalendar expanded onToggle={toggle} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{boxes}{taskBox}</div>
      </div>
    );
  }
  return (
    <div className={clsx("grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)] lg:gap-4")}>
      <div className="grid grid-cols-2 gap-3 lg:flex lg:flex-col">{boxes}{taskBox}</div>
      <DashboardCalendar expanded={false} onToggle={toggle} />
    </div>
  );
}

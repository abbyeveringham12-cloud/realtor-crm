"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useState } from "react";
import { DashboardCalendar } from "@/components/calendar/dashboard-calendar";

export type StatBox = { label: string; value: number; sub?: string; href: string };

const KEY = "crm_calendar_expanded";

/**
 * Top of the dashboard. Normal: the stat boxes stacked down the left with the 3-day calendar beside them.
 * Expanded: the calendar full width (Day / Week / Month / Year) with the boxes in a row underneath.
 */
export function DashboardTop({ stats }: { stats: StatBox[] }) {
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

  if (expanded) {
    return (
      <div className="space-y-4">
        <DashboardCalendar expanded onToggle={toggle} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{boxes}</div>
      </div>
    );
  }
  return (
    <div className={clsx("grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)] lg:gap-4")}>
      <div className="grid grid-cols-2 gap-3 lg:flex lg:flex-col">{boxes}</div>
      <DashboardCalendar expanded={false} onToggle={toggle} />
    </div>
  );
}

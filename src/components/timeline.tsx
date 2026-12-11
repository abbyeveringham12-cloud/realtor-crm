"use client";

import clsx from "clsx";
import { useEffect, useMemo, useState, useTransition } from "react";
import { deleteActivity, toggleTask } from "@/lib/actions";
import { removeConfidentialAccess } from "@/lib/email-tools";
import { PRIORITIES, REPEATS, TASK_TYPES } from "@/lib/due";
import { dateTime, relative } from "@/lib/format";
import { DealPanel, type DealPanelData } from "./deal-panel";
import { EmailComposer } from "./email-composer";
import { LogPanel, type LogKind } from "./log-panel";
import { CallSummary, CallSummaryPeek, hasCallSummary } from "./call-summary";
import { useOutsideClose } from "./menu";
import type { RecordContext } from "./record-context";
import { RichHtml } from "./rich-text";
import { TaskPanel } from "./task-panel";
import { TextComposer } from "./text-composer";

export type TimelineItem = {
  id: string;
  type: "note" | "task" | "call" | "email" | "meeting" | "sms";
  subject: string | null;
  body: string | null;
  bodyHtml: string | null;
  direction: string | null;
  occurredAt: string;
  dueAt: string | null;
  completedAt: string | null;
  reminderAt: string | null;
  repeat: string | null;
  taskType: string | null;
  priority: string | null;
  queue: string | null;
  ownerId: string | null;
  ownerName: string | null;
  contactId: string | null;
  dealId: string | null;
  metadata: Record<string, unknown> | null;
};

type Tab = "all" | "note" | "email" | "call" | "sms" | "task" | "meeting";
const TABS: { key: Tab; label: string; noun: string }[] = [
  { key: "all", label: "All activities", noun: "activities" },
  { key: "note", label: "Notes", noun: "notes" },
  { key: "email", label: "Emails", noun: "emails" },
  { key: "call", label: "Calls", noun: "calls" },
  { key: "sms", label: "Texts", noun: "texts" },
  { key: "task", label: "Tasks", noun: "tasks" },
  { key: "meeting", label: "Meetings", noun: "meetings" },
];

const TYPE_LABEL: Record<TimelineItem["type"], string> = { note: "Note", task: "Task", call: "Call", email: "Email", meeting: "Meeting", sms: "Text" };

const ICON: Record<TimelineItem["type"], string> = {
  note: "bg-amber-100 text-amber-700",
  task: "bg-sky-100 text-sky-700",
  call: "bg-violet-100 text-violet-700",
  email: "bg-emerald-100 text-emerald-700",
  meeting: "bg-rose-100 text-rose-700",
  sms: "bg-teal-100 text-teal-700",
};

type Filters = { range: "" | "7" | "30" | "90" | "365"; owner: string; direction: "" | "INBOUND" | "OUTBOUND"; status: "" | "open" | "done" };
const NO_FILTERS: Filters = { range: "", owner: "", direction: "", status: "" };

type Panel = { kind: "task"; task?: TimelineItem } | { kind: "email"; template?: string; taskId?: string } | { kind: "log"; type: LogKind } | { kind: "deal" } | { kind: "text" } | null;

/**
 * Pass `dealPanel` on a contact page to show the "+ Deal" action.
 * `compact` is the slim version for the deal side panel: action buttons, then `children`, then recent activity only.
 */
export function Timeline({
  items,
  ctx,
  dealPanel,
  compact,
  phoneActionsAbove,
  children,
}: {
  items: TimelineItem[];
  ctx: RecordContext;
  dealPanel?: DealPanelData;
  compact?: boolean;
  /** On phones the page shows its own <PhoneQuickActions> higher up, so hide this row there. */
  phoneActionsAbove?: boolean;
  children?: React.ReactNode;
}) {
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [expanded, setExpanded] = useState({ open: true, v: 0 });
  const [panel, setPanel] = useState<Panel>(null);
  useEffect(() => {
    if (!phoneActionsAbove) return;
    const open = (e: Event) => setPanel((e as CustomEvent<Panel>).detail);
    window.addEventListener(ACTION_EVENT, open);
    return () => window.removeEventListener(ACTION_EVENT, open);
  }, [phoneActionsAbove]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const since = filters.range ? Date.now() - Number(filters.range) * 86_400_000 : null;
    return items.filter((i) => {
      if (tab !== "all" && i.type !== tab) return false;
      if (needle && ![i.subject, i.body, i.ownerName, metaText(i)].some((t) => t?.toLowerCase().includes(needle))) return false;
      if (since && new Date(i.type === "task" && i.dueAt ? i.dueAt : i.occurredAt).getTime() < since && !(i.type === "task" && !i.completedAt)) return false;
      if (filters.owner && i.ownerId !== filters.owner) return false;
      if (filters.direction && i.direction !== filters.direction) return false;
      if (filters.status === "open" && (i.type !== "task" || i.completedAt)) return false;
      if (filters.status === "done" && (i.type !== "task" || !i.completedAt)) return false;
      return true;
    });
  }, [items, tab, q, filters]);

  const upcoming = shown
    .filter((i) => i.type === "task" && !i.completedAt)
    .sort((a, b) => (a.dueAt ? new Date(a.dueAt).getTime() : Infinity) - (b.dueAt ? new Date(b.dueAt).getTime() : Infinity));
  const history = shown.filter((i) => !(i.type === "task" && !i.completedAt));
  const months = groupByMonth(history);
  const noun = TABS.find((t) => t.key === tab)!.noun;
  const filterCount = Object.values(filters).filter(Boolean).length;

  return (
    <div className="space-y-4">
      <div className={clsx("flex-wrap items-center justify-center", phoneActionsAbove ? "hidden md:flex" : "flex", compact ? "gap-1 [&>button]:w-14" : "card gap-2 p-3")}>
        <BasicActions setPanel={setPanel} />
        {dealPanel && <QuickAction label="+ Deal" onClick={() => setPanel({ kind: "deal" })} icon="M3 7h14v10H3z M7 7V4h6v3 M10 10v4 M8 12h4" />}
      </div>

      {children}

      {compact ? (
        <h2 className="border-t border-slate-200 pt-4 text-sm font-semibold">Recent activity</h2>
      ) : (
      <div>
        <div className="no-native-scrollbar flex overflow-x-auto overflow-y-hidden border-b border-slate-200 text-sm">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => { setTab(t.key); setFilters((f) => ({ ...f, direction: "", status: "" })); }}
              className={clsx(
                "-mb-px shrink-0 border-b-2 px-3.5 py-2.5 font-medium",
                tab === t.key ? "border-brand-600 text-[#1d2833]" : "border-transparent text-slate-500 hover:text-[#1d2833]",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-start gap-3">
          <div className="space-y-2">
            <div className="relative">
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={`Search ${noun}`}
                className="w-64 rounded-full border border-slate-300 bg-white py-1.5 pl-4 pr-9 text-sm outline-none focus:border-brand-500"
              />
              <svg viewBox="0 0 20 20" className="pointer-events-none absolute right-3 top-2 size-4 text-slate-500" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="9" cy="9" r="5.5" /><path d="M13 13l4 4" /></svg>
            </div>
            <FilterButton tab={tab} filters={filters} setFilters={setFilters} count={filterCount} users={ctx.users} />
          </div>
          <div className="ml-auto flex flex-col items-end gap-2">
            <button type="button" onClick={() => setExpanded((e) => ({ open: !e.open, v: e.v + 1 }))} className="flex items-center gap-1 text-sm font-semibold">
              {expanded.open ? "Collapse all" : "Expand all"}
              <svg viewBox="0 0 10 6" className="size-2.5 fill-current"><path d="M0 0h10L5 6z" /></svg>
            </button>
            <TabActions tab={tab} setPanel={setPanel} />
          </div>
        </div>
      </div>
      )}

      {upcoming.length > 0 && (
        <section>
          <h3 className={clsx("mb-2 font-semibold", compact ? "text-sm text-slate-600" : "text-lg")}>Upcoming</h3>
          <ol className="space-y-2">
            {upcoming.map((i) => (
              <Entry key={`${i.id}-${expanded.v}`} item={i} dealId={ctx.dealId ?? null} defaultOpen={expanded.open} onEditTask={(t) => setPanel({ kind: "task", task: t })} onWriteEmail={(template, taskId) => setPanel({ kind: "email", template, taskId })} />
            ))}
          </ol>
        </section>
      )}

      {months.map(([month, list]) => (
        <section key={month}>
          <h3 className={clsx("mb-2 font-semibold", compact ? "text-sm text-slate-600" : "text-lg")}>{month}</h3>
          <ol className="space-y-2">
            {list.map((i) => (
              <Entry key={`${i.id}-${expanded.v}`} item={i} dealId={ctx.dealId ?? null} defaultOpen={expanded.open} onEditTask={(t) => setPanel({ kind: "task", task: t })} onWriteEmail={(template, taskId) => setPanel({ kind: "email", template, taskId })} />
            ))}
          </ol>
        </section>
      ))}

      {shown.length === 0 && (
        <div className="py-12 text-center">
          <p className="text-base font-medium text-slate-600">No {noun}</p>
          <p className="mt-1 text-sm text-slate-400">{q || filterCount ? "Nothing matches your search or filters." : "Nothing logged here yet."}</p>
        </div>
      )}

      {panel?.kind === "task" && <TaskPanel key={panel.task?.id ?? "new"} task={panel.task} ctx={ctx} onClose={() => setPanel(null)} />}
      {panel?.kind === "email" && <EmailComposer ctx={ctx} template={panel.template} taskId={panel.taskId} onClose={() => setPanel(null)} />}
      {panel?.kind === "text" && <TextComposer ctx={ctx} onClose={() => setPanel(null)} />}
      {panel?.kind === "deal" && dealPanel && <DealPanel ctx={ctx} data={dealPanel} onClose={() => setPanel(null)} />}
      {panel?.kind === "log" && <LogPanel key={panel.type} kind={panel.type} ctx={ctx} onClose={() => setPanel(null)} />}
    </div>
  );
}

function metaText(i: TimelineItem) {
  const m = i.metadata ?? {};
  return [m.to, m.cc, m.from, m.outcome].flat().filter((x) => typeof x === "string").join(" ");
}

function groupByMonth(list: TimelineItem[]) {
  const map = new Map<string, TimelineItem[]>();
  for (const i of [...list].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())) {
    const key = new Date(i.occurredAt).toLocaleDateString("en-US", { month: "long", year: "numeric" });
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(i);
  }
  return [...map.entries()];
}

const ACTION_EVENT = "timeline-action";

function BasicActions({ setPanel }: { setPanel: (p: Panel) => void }) {
  return (
    <>
      <QuickAction label="Note" onClick={() => setPanel({ kind: "log", type: "note" })} icon="M4 3h9l3 3v11H4z M7 8h6 M7 11h6 M7 14h3" />
      <QuickAction label="Email" onClick={() => setPanel({ kind: "email" })} icon="M3 5h14v10H3z M3 5l7 6 7-6" />
      <QuickAction label="Text" onClick={() => setPanel({ kind: "text" })} icon="M4 4h12v9H9l-4 3v-3H4z M7 8h6 M7 10.5h4" />
      <QuickAction label="Call" onClick={() => setPanel({ kind: "log", type: "call" })} icon="M5 3h3l2 4-2 1a8 8 0 0 0 4 4l1-2 4 2v3a2 2 0 0 1-2 2A13 13 0 0 1 3 5a2 2 0 0 1 2-2z" />
      <QuickAction label="Task" onClick={() => setPanel({ kind: "task" })} icon="M4 5h2v2H4z M9 6h8 M4 10h2v2H4z M9 11h8 M4 15h2v2H4z M9 16h8" />
      <QuickAction label="Meeting" onClick={() => setPanel({ kind: "log", type: "meeting" })} icon="M3 5h14v12H3z M3 9h14 M7 3v4 M13 3v4" />
    </>
  );
}

/** Note/Email/Text/Call/Task/Meeting in one row, for the top of a record page on phones. Opens the page's <Timeline phoneActionsAbove> panels. */
export function PhoneQuickActions() {
  return (
    <div className="flex justify-between [&>button]:w-auto [&>button]:flex-1">
      <BasicActions setPanel={(p) => window.dispatchEvent(new CustomEvent(ACTION_EVENT, { detail: p }))} />
    </div>
  );
}

function QuickAction({ label, icon, onClick }: { label: string; icon: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="group flex w-16 flex-col items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900">
      <span className="flex size-10 items-center justify-center rounded-full bg-brand-50 text-brand-700 transition-colors group-hover:bg-brand-600 group-hover:text-white">
        <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round"><path d={icon} /></svg>
      </span>
      {label}
    </button>
  );
}

function PillButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-2 rounded-full border border-brand-600 bg-white px-4 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50">
      {children}
    </button>
  );
}

function TabActions({ tab, setPanel }: { tab: Tab; setPanel: (p: Panel) => void }) {
  if (tab === "task") return <PillButton onClick={() => setPanel({ kind: "task" })}>☰ Create a task</PillButton>;
  if (tab === "note") return <PillButton onClick={() => setPanel({ kind: "log", type: "note" })}>✎ Create note</PillButton>;
  if (tab === "call") return <PillButton onClick={() => setPanel({ kind: "log", type: "call" })}>☏ Log call</PillButton>;
  if (tab === "sms") return <PillButton onClick={() => setPanel({ kind: "text" })}>✆ Send a text</PillButton>;
  if (tab === "meeting") return <PillButton onClick={() => setPanel({ kind: "log", type: "meeting" })}>▦ Log meeting</PillButton>;
  if (tab === "email")
    return (
      <div className="flex gap-2">
        <PillButton onClick={() => setPanel({ kind: "log", type: "email" })}>⇲ Log an email</PillButton>
        <PillButton onClick={() => setPanel({ kind: "email" })}>✉ Create an email</PillButton>
      </div>
    );
  return null;
}

function FilterButton({
  tab,
  filters,
  setFilters,
  count,
  users,
}: {
  tab: Tab;
  filters: Filters;
  setFilters: (f: Filters) => void;
  count: number;
  users: RecordContext["users"];
}) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters({ ...filters, [k]: v });
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-full border border-brand-600 bg-white px-4 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50">
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 5h14M3 10h14M3 15h14" /><circle cx="7" cy="5" r="1.5" fill="white" /><circle cx="13" cy="10" r="1.5" fill="white" /><circle cx="8" cy="15" r="1.5" fill="white" /></svg>
        Filters{count ? ` (${count})` : ""}
      </button>
      {open && (
        <div className="absolute left-0 z-30 mt-1 w-64 space-y-3 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
          <label className="block">
            <span className="label">Date</span>
            <select value={filters.range} onChange={(e) => set("range", e.target.value as Filters["range"])} className="input">
              <option value="">All time</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="365">Last 12 months</option>
            </select>
          </label>
          <label className="block">
            <span className="label">{tab === "task" ? "Assigned to" : "Owner"}</span>
            <select value={filters.owner} onChange={(e) => set("owner", e.target.value)} className="input">
              <option value="">Anyone</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          {(tab === "email" || tab === "call" || tab === "sms") && (
            <label className="block">
              <span className="label">Direction</span>
              <select value={filters.direction} onChange={(e) => set("direction", e.target.value as Filters["direction"])} className="input">
                <option value="">Both</option>
                <option value="INBOUND">{tab === "email" ? "Received" : "Inbound"}</option>
                <option value="OUTBOUND">{tab === "email" ? "Sent" : "Outbound"}</option>
              </select>
            </label>
          )}
          {tab === "task" && (
            <label className="block">
              <span className="label">Status</span>
              <select value={filters.status} onChange={(e) => set("status", e.target.value as Filters["status"])} className="input">
                <option value="">Any</option>
                <option value="open">Not completed</option>
                <option value="done">Completed</option>
              </select>
            </label>
          )}
          <div className="flex justify-between">
            <button type="button" onClick={() => setFilters(NO_FILTERS)} className="text-sm text-slate-500 hover:underline">Clear all</button>
            <button type="button" onClick={() => setOpen(false)} className="btn-primary">Done</button>
          </div>
        </div>
      )}
    </div>
  );
}

function headline(i: TimelineItem) {
  const m = i.metadata ?? {};
  const who = i.ownerName ?? "";
  switch (i.type) {
    case "task":
      return `Task assigned to ${who || "nobody"}`;
    case "email":
      return i.direction === "INBOUND" ? `Email received${typeof m.from === "string" ? ` from ${m.from}` : ""}` : `Email${who ? ` from ${who}` : ""}`;
    case "call":
      if (m.source === "quo") return `${i.direction === "INBOUND" ? (m.answered === false ? "Missed call" : "Inbound call") : "Outbound call"} · Quo`;
      return `${i.direction === "INBOUND" ? "Inbound call" : "Logged call"}${who ? ` · ${who}` : ""}`;
    case "meeting":
      return `Meeting${who ? ` · ${who}` : ""}`;
    case "note":
      return `Note${who ? ` by ${who}` : ""}`;
    default:
      return TYPE_LABEL[i.type];
  }
}

type Tracking = { opens: number; firstOpenedAt: string | null; lastOpenedAt: string | null; clicks: { url: string; at: string }[] };

function tracking(m: Record<string, unknown>): Tracking | null {
  if (!m.tracked) return null;
  const clicks = Array.isArray(m.clicks) ? (m.clicks as { url: string; at: string }[]) : [];
  return {
    opens: typeof m.opens === "number" ? m.opens : 0,
    firstOpenedAt: typeof m.firstOpenedAt === "string" ? m.firstOpenedAt : null,
    lastOpenedAt: typeof m.lastOpenedAt === "string" ? m.lastOpenedAt : null,
    clicks,
  };
}

/** "Sequence: New lead follow-up · 2/4" chip on emails, texts and tasks a sequence sent or added. */
function SequenceBadge({ m }: { m: Record<string, unknown> }) {
  const s = m.sequence as { id?: string; name?: string; step?: number; steps?: number } | undefined;
  if (!s?.name) return null;
  return (
    <a href={s.id ? `/templates/sequences?id=${s.id}` : undefined} className="ml-2 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 hover:underline" title="Sent by a sequence">
      Sequence: {s.name}
      {s.step ? ` · ${s.step}${s.steps ? `/${s.steps}` : ""}` : ""}
    </a>
  );
}

/** "Opened 3×" / "2 clicks" / "Not opened yet" chip on a tracked email. */
function TrackingBadge({ m }: { m: Record<string, unknown> }) {
  const t = tracking(m);
  if (!t) return null;
  const chip = "ml-2 rounded-full px-2 py-0.5 text-[11px] font-medium";
  if (!t.opens && !t.clicks.length) return <span className={clsx(chip, "bg-slate-100 text-slate-500")}>Not opened yet</span>;
  return (
    <>
      <span className={clsx(chip, "bg-emerald-50 text-emerald-700")}>Opened{t.opens > 1 ? ` ${t.opens}×` : ""}</span>
      {t.clicks.length > 0 && (
        <span className={clsx(chip, "bg-sky-50 text-sky-700")}>
          {t.clicks.length} click{t.clicks.length > 1 ? "s" : ""}
        </span>
      )}
    </>
  );
}

function TrackingDetails({ m }: { m: Record<string, unknown> }) {
  const t = tracking(m);
  if (!t || (!t.opens && !t.clicks.length)) return null;
  const host = (u: string) => {
    try {
      const x = new URL(u);
      return `${x.hostname.replace(/^www\./, "")}${x.pathname === "/" ? "" : x.pathname}`;
    } catch {
      return u;
    }
  };
  return (
    <div className="space-y-0.5 rounded bg-slate-50 px-2 py-1.5 text-xs text-slate-600" suppressHydrationWarning>
      {t.firstOpenedAt && (
        <p>
          👁 Opened {dateTime(t.firstOpenedAt)}
          {t.opens > 1 && t.lastOpenedAt ? ` · ${t.opens} times, last ${relative(t.lastOpenedAt)}` : ""}
        </p>
      )}
      {t.clicks
        .slice(-10)
        .reverse()
        .map((c, i) => (
          <p key={`${c.at}-${i}`} className="truncate">
            🔗 Clicked{" "}
            <a href={c.url} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">
              {host(c.url)}
            </a>{" "}
            · {dateTime(c.at)}
          </p>
        ))}
    </div>
  );
}

function Entry({ item, dealId, defaultOpen, onEditTask, onWriteEmail }: { item: TimelineItem; dealId: string | null; defaultOpen: boolean; onEditTask: (t: TimelineItem) => void; onWriteEmail: (template: string, taskId: string) => void }) {
  const [open, setOpen] = useState(defaultOpen);
  const [showAll, setShowAll] = useState(false);
  const [pending, start] = useTransition();
  if (item.type === "sms") return <TextEntry item={item} />;

  const m = item.metadata ?? {};
  const transcript = typeof m.transcript === "string" ? m.transcript : null;
  const outcome = typeof m.outcome === "string" ? m.outcome : null;
  const attachments = Array.isArray(m.attachments) ? (m.attachments as { name?: string }[]) : [];
  const isTask = item.type === "task";
  const done = isTask && !!item.completedAt;
  const overdue = isTask && !done && item.dueAt && new Date(item.dueAt).getTime() < Date.now();
  const long = (item.body?.length ?? 0) > 500;
  const when = isTask && item.dueAt ? item.dueAt : item.occurredAt;
  const priority = PRIORITIES.find((p) => p.key === (item.priority ?? ""));

  return (
    <li className={clsx("card px-4 py-3", pending && "opacity-50")}>
      <div className="flex items-start gap-2">
        <button type="button" onClick={() => setOpen((o) => !o)} className="mt-0.5 text-slate-500" aria-label={open ? "Collapse" : "Expand"}>
          <svg viewBox="0 0 20 20" className={clsx("size-4 transition-transform", open && "rotate-90")} fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 5l5 5-5 5" /></svg>
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p className="truncate text-sm">
              <span className={clsx("mr-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase", ICON[item.type])}>{TYPE_LABEL[item.type]}</span>
              <span className="font-semibold">{headline(item)}</span>
              <SequenceBadge m={m} />
              {item.type === "email" && <TrackingBadge m={m} />}
              {item.type === "email" && <ConfidentialBadge m={m} />}
            </p>
            <time suppressHydrationWarning className={clsx("shrink-0 text-xs", overdue ? "font-semibold text-red-600" : "text-slate-500")} title={dateTime(when)}>
              {isTask && item.dueAt ? `${overdue ? "Overdue · " : "Due "}${dateTime(item.dueAt)}` : dateTime(item.occurredAt)}
            </time>
          </div>

          {isTask ? (
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => start(() => toggleTask(item.id))}
                className={clsx("flex size-5 shrink-0 items-center justify-center rounded-full border-2", done ? "border-brand-600 bg-brand-600 text-white" : "border-slate-400 hover:border-brand-600")}
                aria-label={done ? "Reopen task" : "Complete task"}
              >
                {done && <svg viewBox="0 0 20 20" className="size-3" fill="none" stroke="currentColor" strokeWidth="3"><path d="M4 10l4 4 8-8" /></svg>}
              </button>
              <button type="button" onClick={() => onEditTask(item)} className={clsx("text-left text-sm font-medium hover:text-brand-700 hover:underline", done && "text-slate-400 line-through")}>
                {item.subject || "Untitled task"}
              </button>
              {!done && typeof item.metadata?.template === "string" && (
                <button
                  type="button"
                  onClick={() => onWriteEmail(item.metadata!.template as string, item.id)}
                  className="ml-auto shrink-0 rounded-full bg-brand-600 px-3 py-0.5 text-xs font-semibold text-white hover:bg-brand-700"
                >
                  Write email
                </button>
              )}
            </div>
          ) : item.type === "call" && hasCallSummary(m) ? (
            !open && <CallSummaryPeek m={m} />
          ) : (
            item.subject && <p className="mt-1 text-sm font-medium">{item.subject}</p>
          )}

          {open && (
            <div className="mt-2 space-y-2">
              {item.type === "email" && (Array.isArray(m.to) || typeof m.from === "string") && (
                <p className="text-xs text-slate-500">
                  {typeof m.from === "string" && <>From {m.from} </>}
                  {Array.isArray(m.to) && m.to.length > 0 && <>to {(m.to as string[]).join(", ")}</>}
                  {Array.isArray(m.cc) && m.cc.length > 0 && <> · cc {(m.cc as string[]).join(", ")}</>}
                </p>
              )}
              {item.type === "email" && <TrackingDetails m={m} />}
              {item.type === "email" && <ConfidentialDetails m={m} />}
              {item.type === "call" && m.source === "quo" && <CallSummary item={item} dealId={dealId} />}
              {item.type === "call" && hasCallSummary(m) ? null : item.bodyHtml ? (
                <div className={clsx("text-sm text-slate-700", !showAll && long && "max-h-40 overflow-hidden")}>
                  <RichHtml html={item.bodyHtml} className={item.type === "email" ? "email-html" : undefined} />
                </div>
              ) : (
                item.body && <div className={clsx("whitespace-pre-wrap break-words text-sm text-slate-700", !showAll && long && "line-clamp-6")}>{item.body}</div>
              )}
              {item.type === "call" && m.source === "quo" && <QuoCallDetails m={m} />}
              {attachments.length > 0 && <p className="text-xs text-slate-500">📎 {attachments.map((a) => a.name).join(", ")}</p>}
              {transcript && showAll && (
                <div className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs text-slate-600">{transcript}</div>
              )}
              {isTask && (
                <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-100 pt-2 text-xs text-slate-500">
                  <span>Type <b className="text-slate-700">{TASK_TYPES.find((t) => t.key === item.taskType)?.label ?? "To-do"}</b></span>
                  <span className="flex items-center gap-1">Priority <span className={clsx("size-2 rounded-full", priority?.dot)} /><b className="text-slate-700">{priority?.label ?? "None"}</b></span>
                  {item.queue && <span>Queue <b className="text-slate-700">{item.queue}</b></span>}
                  {item.repeat && <span>Repeats <b className="text-slate-700">{REPEATS.find((r) => r.key === item.repeat)?.label ?? item.repeat}</b></span>}
                  {item.reminderAt && <span suppressHydrationWarning>Reminder <b className="text-slate-700">{dateTime(item.reminderAt)}</b></span>}
                </div>
              )}
              {outcome && <p className="text-xs text-slate-500">Outcome <b className="text-slate-700">{outcome}</b></p>}
              <div className="flex gap-4 text-xs text-slate-500">
                {(long || transcript) && (
                  <button type="button" onClick={() => setShowAll((o) => !o)} className="text-brand-700 hover:underline">
                    {showAll ? "Show less" : transcript ? "Show transcript" : "Show more"}
                  </button>
                )}
                {isTask && <button type="button" onClick={() => onEditTask(item)} className="hover:text-slate-800">Edit</button>}
                <span suppressHydrationWarning className="text-slate-400">{isTask ? `Created ${relative(item.occurredAt)}` : relative(item.occurredAt)}</span>
                <button
                  type="button"
                  onClick={() => { if (confirm(`Delete this ${TYPE_LABEL[item.type].toLowerCase()}?`)) start(() => deleteActivity(item.id)); }}
                  className="ml-auto hover:text-red-600"
                >
                  Delete
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

/** Next steps from Quo's AI summary, call length, and a link that opens the call (and its recording) in Quo. */
function QuoCallDetails({ m }: { m: Record<string, unknown> }) {
  const next = hasCallSummary(m) ? [] : Array.isArray(m.nextSteps) ? (m.nextSteps as string[]) : [];
  const secs = typeof m.durationSec === "number" ? m.durationSec : null;
  const url = typeof m.quoUrl === "string" ? m.quoUrl : null;
  return (
    <div className="space-y-2">
      {next.length > 0 && (
        <div className="text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Next steps</p>
          <ul className="ml-5 list-disc text-slate-700">
            {next.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
        {secs !== null && secs > 0 && <span>Duration <b className="text-slate-700">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</b></span>}
        {url && m.answered !== false && (
          <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1 font-semibold text-brand-700 hover:bg-brand-100">
            ▶ Play recording in Quo
          </a>
        )}
        {url && m.answered === false && (
          <a href={url} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">Open in Quo</a>
        )}
      </div>
    </div>
  );
}

/** A Quo text, shown as a chat bubble: inbound on the left, outbound on the right. */
function TextEntry({ item }: { item: TimelineItem }) {
  const out = item.direction === "OUTBOUND";
  const m = item.metadata ?? {};
  const media = Array.isArray(m.media) ? (m.media as { url?: string; type?: string }[]).filter((x) => x?.url) : [];
  const inbox = typeof m.inboxNumber === "string" ? m.inboxNumber : null;
  const other = out ? (Array.isArray(m.to) ? String(m.to[0] ?? "") : "") : typeof m.from === "string" ? m.from : "";
  return (
    <li className={clsx("flex gap-3", out && "flex-row-reverse")}>
      <span className={clsx("mt-0.5 h-fit rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase", ICON.sms)}>text</span>
      <div className={clsx("max-w-[80%] min-w-0", out && "text-right")}>
        <div
          className={clsx(
            "inline-block whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-left text-sm",
            out ? "bg-brand-600 text-white" : "border border-slate-200 bg-white text-slate-700",
          )}
        >
          {item.body}
          {media.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-2">
              {media.map((x, i) => (
                <a key={i} href={x.url} target="_blank" rel="noreferrer" className="underline">
                  {x.type?.startsWith("image/") ? "Photo" : "Attachment"} {media.length > 1 ? i + 1 : ""}
                </a>
              ))}
            </div>
          )}
        </div>
        <p className="mt-0.5 text-xs text-slate-400">
          {out ? "Sent" : "Received"}
          {out && inbox ? ` from ${inbox}` : !out && other ? ` from ${other}` : ""}
          {" · "}
          <time suppressHydrationWarning title={dateTime(item.occurredAt)}>
            {relative(item.occurredAt)}
          </time>
        </p>
      </div>
    </li>
  );
}

type ConfidentialMeta = { id: string; expiresAt: string; passcode?: boolean; revokedAt?: string };
const confidentialOf = (m: Record<string, unknown>) => (m.confidential && typeof m.confidential === "object" ? (m.confidential as ConfidentialMeta) : null);

/** "Confidential" chip on an email sent in confidential mode. */
function ConfidentialBadge({ m }: { m: Record<string, unknown> }) {
  const c = confidentialOf(m);
  if (!c) return null;
  const over = !!c.revokedAt || new Date(c.expiresAt).getTime() < Date.now();
  return <span className={clsx("ml-2 rounded-full px-2 py-0.5 text-[11px] font-medium", over ? "bg-slate-100 text-slate-500" : "bg-brand-50 text-brand-700")}>🔒 Confidential{over ? (c.revokedAt ? " · access removed" : " · expired") : ""}</span>;
}

/** Expiry and a "Remove access" button, like Gmail's confidential mode. */
function ConfidentialDetails({ m }: { m: Record<string, unknown> }) {
  const c = confidentialOf(m);
  const [pending, start] = useTransition();
  const [removed, setRemoved] = useState(false);
  if (!c) return null;
  const gone = removed || !!c.revokedAt;
  const expired = new Date(c.expiresAt).getTime() < Date.now();
  return (
    <p className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
      <span>
        {gone ? "Access removed. " : expired ? "Expired " : "Expires "}
        {!gone && dateTime(c.expiresAt)}
        {c.passcode ? " · SMS passcode" : ""}
      </span>
      {!gone && !expired && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            confirm("Remove access? The recipient won't be able to open this email any more.") &&
            start(async () => {
              const r = await removeConfidentialAccess(c.id);
              if (r.ok) setRemoved(true);
            })
          }
          className="font-semibold text-brand-700 hover:underline"
        >
          {pending ? "Removing…" : "Remove access"}
        </button>
      )}
    </p>
  );
}

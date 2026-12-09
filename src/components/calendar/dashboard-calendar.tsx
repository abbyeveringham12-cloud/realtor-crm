"use client";

import { brand } from "@brand";
import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CalendarInfo } from "@/app/api/calendar/route";
import type { CalEvent } from "@/lib/google-calendar";
import { Caret, useOutsideClose } from "@/components/menu";
import { EventDialog, EventPopover, draftFromEvent, draftPayload, newDraft, type Draft } from "./event-dialog";
import {
  CALENDAR_SWATCHES,
  EVENT_COLORS,
  HOUR,
  addDays,
  atMinutes,
  coversDay,
  fmtHour,
  fmtRange,
  fmtTime,
  isAllDayRow,
  layoutDay,
  parseWhen,
  sameDay,
  snap,
  startOfDay,
  stepAnchor,
  textOn,
  viewRange,
  viewTitle,
  type Shown,
  type View,
} from "./utils";

type Prefs = { hidden: string[]; shown: string[]; colors: Record<string, string>; extra: { id: string; name: string }[]; view: View };
const PREFS_KEY = "crm_calendar_prefs";
const DEFAULT_PREFS: Prefs = { hidden: [], shown: [], colors: {}, extra: [], view: "week" };
const loadPrefs = (): Prefs => {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") };
  } catch {
    return DEFAULT_PREFS;
  }
};

const TEAM_COLORS = ["#3f51b5", "#8e24aa", "#0b8043", "#f4511e", "#039be5", "#e67c73"];
const canWrite = (role: string) => role === "owner" || role === "writer";

type Drag =
  | { kind: "create"; day: number; a: number; b: number; moved: boolean }
  | { kind: "move"; ev: Shown; day: number; start: number; len: number; offset: number; moved: boolean; x: number; y: number }
  | { kind: "resize"; ev: Shown; day: number; start: number; end: number; moved: boolean };

/**
 * The dashboard's Google Calendar. Compact = the 3-day view beside the stat boxes; expanded = full width
 * with Day / Week / Month / Year. Everything reads and writes Google Calendar directly, so changes made
 * in Google show up here (refreshed every minute and whenever the tab comes back into focus).
 */
export function DashboardCalendar({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [status, setStatus] = useState<{ connected: boolean; listAccess: boolean; error: string | null } | null>(null);
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [calErrors, setCalErrors] = useState<Record<string, string>>({});
  const [busyOnly, setBusyOnly] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [popover, setPopover] = useState<{ ev: Shown; at: { x: number; y: number } } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  // Dates depend on the browser's time zone, so draw the calendar only in the browser (not on the server).
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    setAnchor(startOfDay(new Date()));
    setNow(new Date());
  }, []);
  const view: View = expanded ? prefs.view : "3day";
  const setPrefs = (fn: (p: Prefs) => Prefs) =>
    setPrefsState((p) => {
      const next = fn(p);
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    });

  useEffect(() => setPrefsState(loadPrefs()), []);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    fetch("/api/calendar")
      .then((r) => r.json())
      .then((j: { connected?: boolean; listAccess?: boolean; calendars?: CalendarInfo[]; error?: string | null }) => {
        setStatus({ connected: !!j.connected, listAccess: !!j.listAccess, error: j.error ?? null });
        setCalendars(j.calendars ?? []);
      })
      .catch(() => setStatus({ connected: false, listAccess: false, error: "Couldn't load your calendars." }));
  }, []);

  // Every calendar on the list, including ones typed in under "Other calendars".
  const allCalendars = useMemo(() => {
    const list = [...calendars];
    for (const x of prefs.extra) if (!list.some((c) => c.id.toLowerCase() === x.id.toLowerCase())) list.push({ id: x.id, name: x.name, color: "#616161", accessRole: "team", primary: false, team: false, selected: true });
    return list;
  }, [calendars, prefs.extra]);

  const colorOf = useCallback(
    (id: string) => {
      if (prefs.colors[id]) return prefs.colors[id]!;
      const c = allCalendars.find((x) => x.id === id);
      if (!c) return brand.colors.primary;
      if (c.team || c.accessRole === "team") {
        const i = allCalendars.filter((x) => x.team || x.accessRole === "team").indexOf(c);
        return c.accessRole === "team" ? TEAM_COLORS[i % TEAM_COLORS.length]! : c.color;
      }
      return c.color;
    },
    [prefs.colors, allCalendars],
  );

  const isOn = useCallback(
    (c: CalendarInfo) => (prefs.hidden.includes(c.id) ? false : prefs.shown.includes(c.id) || c.primary || c.team || c.selected),
    [prefs.hidden, prefs.shown],
  );
  const enabledIds = useMemo(() => allCalendars.filter(isOn).map((c) => c.id), [allCalendars, isOn]);
  const range = useMemo(() => viewRange(view, anchor), [view, anchor]);

  const reqId = useRef(0);
  const load = useCallback(async () => {
    if (!status?.connected || enabledIds.length === 0) return setEvents([]);
    const id = ++reqId.current;
    setLoading(true);
    try {
      const q = new URLSearchParams({ from: range.from.toISOString(), to: range.to.toISOString(), ids: enabledIds.join(",") });
      const r = await fetch(`/api/calendar/events?${q}`);
      const j = (await r.json()) as { events?: CalEvent[]; calendars?: { id: string; ok: boolean; busyOnly?: boolean; error?: string }[]; error?: string };
      if (id !== reqId.current) return;
      if (!r.ok) throw new Error(j.error ?? "Couldn't load events");
      setEvents(j.events ?? []);
      setCalErrors(Object.fromEntries((j.calendars ?? []).filter((c) => !c.ok).map((c) => [c.id, c.error ?? "Couldn't load"])));
      setBusyOnly(Object.fromEntries((j.calendars ?? []).map((c) => [c.id, !!c.busyOnly])));
    } catch (e) {
      if (id === reqId.current) setToast(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [status?.connected, enabledIds, range]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const t = setInterval(load, 60000);
    const onFocus = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const shown: Shown[] = useMemo(
    () =>
      events
        .filter((e) => enabledIds.includes(e.calendarId))
        .map((e) => {
          const cal = allCalendars.find((c) => c.id === e.calendarId);
          const color = e.colorId && EVENT_COLORS[e.colorId] ? EVENT_COLORS[e.colorId]!.hex : colorOf(e.calendarId);
          return {
            ...e,
            s: parseWhen(e.start, e.allDay),
            e: parseWhen(e.end, e.allDay),
            color,
            editable: !e.busyOnly && !!cal && canWrite(cal.accessRole),
            key: `${e.calendarId}|${e.id}`,
          };
        }),
    [events, enabledIds, allCalendars, colorOf],
  );

  const primaryId = allCalendars.find((c) => c.primary)?.id ?? allCalendars[0]?.id ?? "primary";
  const writableIds = allCalendars.filter((c) => canWrite(c.accessRole)).map((c) => c.id);
  const createAt = (start: Date, end: Date, allDay = false) => {
    if (!status?.connected) return;
    setPopover(null);
    setDraft(newDraft(writableIds.includes(primaryId) ? primaryId : writableIds[0] ?? primaryId, start, end, allDay));
  };
  const openEvent = (ev: Shown, at: { x: number; y: number }) => setPopover({ ev, at });

  // --- saving -------------------------------------------------------------
  const send = async (method: "POST" | "PATCH" | "DELETE", body?: unknown, query?: string) => {
    const r = await fetch(`/api/calendar/events${query ? `?${query}` : ""}`, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = (await r.json().catch(() => ({}))) as { error?: string; event?: CalEvent };
    if (!r.ok) throw new Error(j.error ?? "Google Calendar didn't accept that");
    return j;
  };

  const saveDraft = async (d: Draft, scope: "this" | "all") => {
    try {
      const p = draftPayload(d);
      const j = d.id ? await send("PATCH", { ...p, scope }) : await send("POST", p);
      if (j.event && scope === "this") {
        const ev = j.event;
        setEvents((list) => (d.id ? list.map((x) => (x.id === d.id && x.calendarId === d.originalCalendarId ? ev : x)) : [...list, ev]));
      }
      setDraft(null);
      setToast(d.id ? "Event updated in Google Calendar" : "Event added to Google Calendar");
      load();
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };

  const deleteEv = async (ev: Pick<Shown, "id" | "calendarId" | "attendees">, scope: "this" | "all") => {
    try {
      const q = new URLSearchParams({ calendarId: ev.calendarId, eventId: ev.id, scope, notify: ev.attendees.length ? "1" : "0" });
      await send("DELETE", undefined, q.toString());
      setEvents((list) => list.filter((x) => !(x.id === ev.id && x.calendarId === ev.calendarId)));
      setPopover(null);
      setDraft(null);
      setToast("Event deleted");
      load();
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };

  const moveTo = async (ev: Shown, start: Date, end: Date) => {
    const before = events;
    setEvents((list) => list.map((x) => (x.id === ev.id && x.calendarId === ev.calendarId ? { ...x, start: start.toISOString(), end: end.toISOString() } : x)));
    try {
      await send("PATCH", {
        calendarId: ev.calendarId,
        eventId: ev.id,
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        hadGuests: ev.attendees.length > 0,
        hasMeet: !!ev.meetLink,
        scope: "this",
      });
      setToast(`Moved to ${start.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}, ${fmtTime(start)}`);
    } catch (e) {
      setEvents(before);
      setToast(e instanceof Error ? e.message : String(e));
    }
  };

  const calName = (id: string) => allCalendars.find((c) => c.id === id)?.name ?? id;

  return (
    <section className={clsx("card relative flex min-w-0 flex-col overflow-hidden", expanded ? "h-[calc(100vh-8rem)] min-h-[560px]" : "h-[560px] lg:h-full lg:min-h-[440px] lg:[contain:size]")}>
      <Header
        view={view}
        expanded={expanded}
        anchor={anchor}
        loading={loading}
        onToday={() => setAnchor(startOfDay(new Date()))}
        onStep={(dir) => setAnchor((a) => stepAnchor(view, a, dir))}
        onView={(v) => setPrefs((p) => ({ ...p, view: v }))}
        onToggle={onToggle}
        onCreate={() => {
          const s = new Date();
          s.setMinutes(snap(s.getMinutes() + 30), 0, 0);
          createAt(s, new Date(+s + 3600000));
        }}
        canCreate={!!status?.connected}
        calendarsMenu={
          <CalendarsMenu
            calendars={allCalendars}
            isOn={isOn}
            colorOf={colorOf}
            errors={calErrors}
            busyOnly={busyOnly}
            listAccess={!!status?.listAccess}
            onToggle={(c) =>
              setPrefs((p) =>
                isOn(c)
                  ? { ...p, hidden: [...p.hidden.filter((x) => x !== c.id), c.id], shown: p.shown.filter((x) => x !== c.id) }
                  : { ...p, hidden: p.hidden.filter((x) => x !== c.id), shown: [...p.shown.filter((x) => x !== c.id), c.id] },
              )
            }
            onColor={(id, color) => setPrefs((p) => ({ ...p, colors: { ...p.colors, [id]: color } }))}
            onAdd={(id) => setPrefs((p) => ({ ...p, extra: [...p.extra.filter((x) => x.id !== id), { id, name: id }], hidden: p.hidden.filter((x) => x !== id) }))}
            onRemove={(id) => setPrefs((p) => ({ ...p, extra: p.extra.filter((x) => x.id !== id) }))}
          />
        }
      />

      {!mounted ? (
        <div className="flex-1" />
      ) : status && !status.connected ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-slate-600">
          <p>Connect your Google account to see and edit your Google Calendar here.</p>
          <a href="/api/gmail/connect" className="btn-primary">Connect Google</a>
        </div>
      ) : view === "month" ? (
        <MonthView range={range} anchor={anchor} events={shown} now={now} onDay={(d) => { setAnchor(d); setPrefs((p) => ({ ...p, view: "day" })); }} onCreate={(d) => createAt(d, addDays(d, 1), true)} onOpen={openEvent} />
      ) : view === "year" ? (
        <YearView anchor={anchor} events={shown} now={now} onDay={(d) => { setAnchor(d); setPrefs((p) => ({ ...p, view: "day" })); }} />
      ) : (
        <TimeGrid days={range.days} events={shown} now={now} compact={!expanded} onCreate={createAt} onOpen={openEvent} onMove={moveTo} onDayClick={expanded ? (d) => { setAnchor(d); setPrefs((p) => ({ ...p, view: "day" })); } : undefined} />
      )}

      {status?.connected && !status.listAccess && expanded && (
        <p className="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-500">
          Showing your main calendar and teammates. To also see your other Google calendars (holidays, shared ones), <a href="/api/gmail/connect" className="text-brand-700 underline">reconnect Google</a>.
        </p>
      )}
      {toast && <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-md bg-slate-800 px-3 py-1.5 text-xs text-white shadow-lg">{toast}</div>}

      {popover && (
        <EventPopover
          ev={popover.ev}
          at={popover.at}
          calendarName={calName(popover.ev.calendarId)}
          onClose={() => setPopover(null)}
          onEdit={popover.ev.editable ? () => { const ev = popover.ev; setPopover(null); setDraft(draftFromEvent(ev)); } : undefined}
          onDelete={popover.ev.editable ? (scope) => deleteEv(popover.ev, scope) : undefined}
        />
      )}
      {draft && (
        <EventDialog
          draft={draft}
          calendars={allCalendars}
          colorOf={colorOf}
          onClose={() => setDraft(null)}
          onSave={saveDraft}
          onDelete={draft.id ? (scope) => deleteEv({ id: draft.id!, calendarId: draft.originalCalendarId ?? draft.calendarId, attendees: draft.hadGuests ? [{ email: "x", name: null, response: "", organizer: false, self: false, optional: false }] : [] }, scope) : undefined}
        />
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

const iconBtn = "rounded-full p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40";

function Header({
  view,
  expanded,
  anchor,
  loading,
  onToday,
  onStep,
  onView,
  onToggle,
  onCreate,
  canCreate,
  calendarsMenu,
}: {
  view: View;
  expanded: boolean;
  anchor: Date;
  loading: boolean;
  onToday: () => void;
  onStep: (dir: 1 | -1) => void;
  onView: (v: View) => void;
  onToggle: () => void;
  onCreate: () => void;
  canCreate: boolean;
  calendarsMenu: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-slate-100 px-3 py-2">
      <h2 className="mr-1 text-sm font-semibold">Calendar</h2>
      <button type="button" onClick={onToday} className="rounded-full border border-slate-300 px-3 py-0.5 text-xs font-medium hover:bg-slate-50">Today</button>
      <div className="flex">
        <button type="button" aria-label="Previous" className={iconBtn} onClick={() => onStep(-1)}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <button type="button" aria-label="Next" className={iconBtn} onClick={() => onStep(1)}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      </div>
      <p className="min-w-0 truncate text-sm font-medium text-slate-800">{viewTitle(view, anchor)}</p>
      {loading && <span className="h-3 w-3 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" aria-label="Loading" />}
      <div className="ml-auto flex items-center gap-1.5">
        {calendarsMenu}
        {expanded && (
          <select value={view} onChange={(e) => onView(e.target.value as View)} className="input w-auto py-0.5 text-xs" aria-label="View">
            <option value="day">Day</option>
            <option value="week">Week</option>
            <option value="month">Month</option>
            <option value="year">Year</option>
          </select>
        )}
        <button type="button" disabled={!canCreate} onClick={onCreate} className="flex items-center gap-1 rounded-full bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
          <span className="text-base leading-none">+</span> Create
        </button>
        <button type="button" onClick={onToggle} className={iconBtn} title={expanded ? "Minimize" : "Expand"} aria-label={expanded ? "Minimize calendar" : "Expand calendar"}>
          {expanded ? (
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
          )}
        </button>
      </div>
    </div>
  );
}

function CalendarsMenu({
  calendars,
  isOn,
  colorOf,
  errors,
  busyOnly,
  listAccess,
  onToggle,
  onColor,
  onAdd,
  onRemove,
}: {
  calendars: CalendarInfo[];
  isOn: (c: CalendarInfo) => boolean;
  colorOf: (id: string) => string;
  errors: Record<string, string>;
  busyOnly: Record<string, boolean>;
  listAccess: boolean;
  onToggle: (c: CalendarInfo) => void;
  onColor: (id: string, color: string) => void;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutsideClose(open, close);
  const mine = calendars.filter((c) => !c.team && (c.accessRole === "owner" || c.primary));
  const team = calendars.filter((c) => c.team);
  const other = calendars.filter((c) => !mine.includes(c) && !team.includes(c));

  const row = (c: CalendarInfo, removable = false) => (
    <li key={c.id} className="group">
      <div className="flex items-center gap-2 rounded px-1 py-1 hover:bg-slate-50">
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
          <input type="checkbox" checked={isOn(c)} onChange={() => onToggle(c)} className="h-4 w-4 shrink-0 rounded" style={{ accentColor: colorOf(c.id) }} />
          <span className="truncate" title={c.id}>{c.name}</span>
        </label>
        {busyOnly[c.id] && <span className="shrink-0 text-[10px] text-slate-500" title="Only free/busy is shared with you">busy only</span>}
        <button type="button" title="Colour" onClick={() => setPicking(picking === c.id ? null : c.id)} className="h-4 w-4 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: colorOf(c.id) }} />
        {removable && (
          <button type="button" title="Remove" onClick={() => onRemove(c.id)} className="shrink-0 text-slate-400 hover:text-red-600">×</button>
        )}
      </div>
      {errors[c.id] && <p className="px-7 text-[11px] text-red-600">{errors[c.id]}</p>}
      {picking === c.id && (
        <div className="flex flex-wrap gap-1 px-7 pb-1.5 pt-0.5">
          {CALENDAR_SWATCHES.map((hex) => (
            <button key={hex} type="button" title={hex} onClick={() => { onColor(c.id, hex); setPicking(null); }} className={clsx("h-5 w-5 rounded-full ring-offset-1", colorOf(c.id) === hex && "ring-2 ring-slate-700")} style={{ background: hex }} />
          ))}
        </div>
      )}
    </li>
  );

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 rounded-full border border-slate-300 px-2.5 py-0.5 text-xs font-medium hover:bg-slate-50" aria-expanded={open}>
        <span className="flex -space-x-1">
          {calendars.filter(isOn).slice(0, 4).map((c) => <span key={c.id} className="h-2.5 w-2.5 rounded-full ring-1 ring-white" style={{ background: colorOf(c.id) }} />)}
        </span>
        Calendars <Caret />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-1 max-h-[70vh] w-72 overflow-auto rounded-lg bg-white p-2 text-sm shadow-xl ring-1 ring-slate-200">
          <p className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">My calendars</p>
          <ul>{mine.map((c) => row(c))}</ul>
          {team.length > 0 && (
            <>
              <p className="mt-2 px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Team</p>
              <ul>{team.map((c) => row(c))}</ul>
            </>
          )}
          <p className="mt-2 px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Other calendars</p>
          <ul>{other.map((c) => row(c, c.accessRole === "team"))}</ul>
          <form
            className="mt-1 flex gap-1 px-1"
            onSubmit={(e) => {
              e.preventDefault();
              const v = adding.trim();
              if (!v) return;
              onAdd(v);
              setAdding("");
            }}
          >
            <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add a calendar by email" className="input py-1 text-xs" />
            <button className="btn py-1 text-xs">Add</button>
          </form>
          {!listAccess && (
            <p className="mt-2 px-1 text-[11px] text-slate-500">
              <a href="/api/gmail/connect" className="text-brand-700 underline">Reconnect Google</a> to list all your Google calendars here.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function TimeGrid({
  days,
  events,
  now,
  compact,
  onCreate,
  onOpen,
  onMove,
  onDayClick,
}: {
  days: Date[];
  events: Shown[];
  now: Date;
  compact: boolean;
  onCreate: (s: Date, e: Date, allDay?: boolean) => void;
  onOpen: (ev: Shown, at: { x: number; y: number }) => void;
  onMove: (ev: Shown, s: Date, e: Date) => void;
  onDayClick?: (d: Date) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const colRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [drag, setDragState] = useState<Drag | null>(null);
  const lastPointer = useRef("mouse");
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };

  // Start scrolled to the working day.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Working hours first; later in the day, keep the next few hours in view.
    const h = days.some((d) => sameDay(d, new Date())) ? Math.min(16, Math.max(7, new Date().getHours() - 2)) : 8;
    el.scrollTop = h * HOUR;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const minAt = (clientY: number, day: number) => {
    const r = colRefs.current[day]?.getBoundingClientRect();
    if (!r) return 0;
    return Math.min(24 * 60, Math.max(0, ((clientY - r.top) / HOUR) * 60));
  };
  const dayAt = (clientX: number, fallback: number) => {
    const i = colRefs.current.findIndex((el) => {
      const r = el?.getBoundingClientRect();
      return r && clientX >= r.left && clientX < r.right;
    });
    return i === -1 ? fallback : i;
  };

  // Listeners go on the window as soon as the pointer goes down, so even a very quick click is caught.
  const handlers = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void } | null>(null);
  {
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (d.kind === "create") {
        const m = snap(minAt(e.clientY, d.day));
        if (m !== d.b) setDrag({ ...d, b: m, moved: true });
      } else if (d.kind === "move") {
        const far = Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4;
        if (!far && !d.moved) return;
        const day = dayAt(e.clientX, d.day);
        const start = Math.max(0, Math.min(24 * 60 - 15, snap(minAt(e.clientY, day) - d.offset)));
        setDrag({ ...d, day, start, moved: true });
      } else {
        const end = Math.max(d.start + 15, snap(minAt(e.clientY, d.day)));
        if (end !== d.end) setDrag({ ...d, end, moved: true });
      }
    };
    const up = (e: PointerEvent) => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      window.removeEventListener("pointermove", winMove);
      window.removeEventListener("pointerup", winUp);
      window.removeEventListener("pointercancel", winCancel);
      if (!d) return;
      const day = days[d.day]!;
      if (d.kind === "create") {
        const a = Math.min(d.a, d.b), b = Math.max(d.a, d.b);
        if (!d.moved || b - a < 15) onCreate(atMinutes(day, a), atMinutes(day, Math.min(a + 60, 24 * 60)));
        else onCreate(atMinutes(day, a), atMinutes(day, b));
      } else if (d.kind === "move") {
        if (!d.moved) onOpen(d.ev, { x: e.clientX, y: e.clientY });
        else {
          const s = atMinutes(day, d.start);
          if (+s !== +d.ev.s) onMove(d.ev, s, new Date(+s + d.len * 60000));
        }
      } else if (d.moved) {
        const s = d.ev.s;
        const end = atMinutes(day, d.end);
        if (+end !== +d.ev.e) onMove(d.ev, s, end);
      }
    };
    handlers.current = { move, up };
  }
  const winMove = useCallback((e: PointerEvent) => handlers.current?.move(e), []);
  const winUp = useCallback((e: PointerEvent) => handlers.current?.up(e), []);
  const winCancel = useCallback(() => {
    dragRef.current = null;
    setDragState(null);
    window.removeEventListener("pointermove", winMove);
    window.removeEventListener("pointerup", winUp);
    window.removeEventListener("pointercancel", winCancel);
  }, [winMove, winUp]);
  const begin = (d: Drag) => {
    dragRef.current = d;
    setDrag(d);
    window.addEventListener("pointermove", winMove);
    window.addEventListener("pointerup", winUp);
    window.addEventListener("pointercancel", winCancel);
  };
  useEffect(() => () => {
    window.removeEventListener("pointermove", winMove);
    window.removeEventListener("pointerup", winUp);
  }, [winMove, winUp]);

  const allDayRows = days.map((d) => events.filter((ev) => isAllDayRow(ev) && coversDay(ev, d)));
  const hasAllDay = allDayRows.some((r) => r.length > 0);
  const cols = `3rem repeat(${days.length}, minmax(0, 1fr))`;

  return (
    <div className="flex min-h-0 flex-1 flex-col select-none">
      {/* Day headings */}
      <div className="grid border-b border-slate-100" style={{ gridTemplateColumns: cols }}>
        <div />
        {days.map((d) => {
          const today = sameDay(d, now);
          return (
            <button
              key={+d}
              type="button"
              disabled={!onDayClick}
              onClick={() => onDayClick?.(d)}
              className="flex flex-col items-center py-1.5 disabled:cursor-default"
            >
              <span className={clsx("text-[11px] font-semibold uppercase", today ? "text-brand-600" : "text-slate-500")}>
                {compact && today ? "Today" : d.toLocaleDateString("en-US", { weekday: "short" })}
              </span>
              <span className={clsx("mt-0.5 flex h-8 w-8 items-center justify-center rounded-full text-lg", today ? "bg-brand-600 font-semibold text-white" : "text-slate-800 hover:bg-slate-100")}>{d.getDate()}</span>
            </button>
          );
        })}
      </div>
      {/* All-day row */}
      {hasAllDay && (
        <div className="grid max-h-24 overflow-y-auto border-b border-slate-200" style={{ gridTemplateColumns: cols }}>
          <div className="pr-1 pt-1 text-right text-[10px] text-slate-500">all day</div>
          {allDayRows.map((row, i) => (
            <div key={i} className="space-y-0.5 border-l border-slate-100 p-0.5" onDoubleClick={() => onCreate(days[i]!, addDays(days[i]!, 1), true)}>
              {row.map((ev) => (
                <button
                  key={ev.key}
                  type="button"
                  onClick={(e) => onOpen(ev, { x: e.clientX, y: e.clientY })}
                  className="block w-full truncate rounded px-1.5 py-0.5 text-left text-xs font-medium"
                  style={{ background: ev.color, color: textOn(ev.color) }}
                >
                  {ev.title}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      {/* Hours */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="relative grid" style={{ gridTemplateColumns: cols, height: 24 * HOUR }}>
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="absolute right-1.5 -translate-y-1/2 text-[10px] text-slate-500" style={{ top: h * HOUR }}>{fmtHour(h)}</span>
            ))}
          </div>
          {days.map((day, di) => {
            const items = layoutDay(events, day);
            const today = sameDay(day, now);
            return (
              <div
                key={+day}
                ref={(el) => { colRefs.current[di] = el; }}
                className="relative cursor-pointer border-l border-slate-100"
                style={{ backgroundImage: `repeating-linear-gradient(to bottom, var(--color-neutral-200) 0 1px, transparent 1px ${HOUR}px)` }}
                onClick={(e) => {
                  // Phones and tablets: a tap adds an hour-long event (dragging there scrolls instead).
                  if (lastPointer.current !== "touch" || e.target !== e.currentTarget) return;
                  const m = snap(minAt(e.clientY, di) - 7);
                  onCreate(atMinutes(day, m), atMinutes(day, Math.min(m + 60, 24 * 60)));
                }}
                onPointerDown={(e) => {
                  lastPointer.current = e.pointerType;
                  if (e.pointerType === "touch") return;
                  if (e.button !== 0 || e.target !== e.currentTarget) return;
                  const m = snap(minAt(e.clientY, di) - 7);
                  begin({ kind: "create", day: di, a: m, b: m + 30, moved: false });
                }}
              >
                {items.map(({ ev, top, bottom, col, cols: n }) => {
                  const dragging = drag && drag.kind !== "create" && drag.ev.key === ev.key && drag.moved;
                  const h = ((bottom - top) / 60) * HOUR;
                  const short = bottom - top < 45;
                  return (
                    <div
                      key={ev.key}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === "Enter" && onOpen(ev, { x: 200, y: 200 })}
                      onClick={(e) => lastPointer.current === "touch" && onOpen(ev, { x: e.clientX, y: e.clientY })}
                      onPointerDown={(e) => {
                        lastPointer.current = e.pointerType;
                        if (e.button !== 0 || e.pointerType === "touch") return;
                        e.stopPropagation();
                        const single = sameDay(ev.s, new Date(+ev.e - 1));
                        if (!ev.editable || !single) {
                          const at = { x: e.clientX, y: e.clientY };
                          const up = () => { onOpen(ev, at); window.removeEventListener("pointerup", up); };
                          window.addEventListener("pointerup", up);
                          return;
                        }
                        const offset = minAt(e.clientY, di) - top;
                        begin({ kind: "move", ev, day: di, start: top, len: (+ev.e - +ev.s) / 60000, offset, moved: false, x: e.clientX, y: e.clientY });
                      }}
                      className={clsx("absolute overflow-hidden rounded-md px-1.5 text-left leading-tight shadow-sm ring-1 ring-white", ev.editable ? "cursor-grab" : "cursor-pointer", dragging && "opacity-40")}
                      style={{
                        top: (top / 60) * HOUR,
                        height: Math.max(h - 1, 14),
                        left: `calc(${(col / n) * 100}% + 1px)`,
                        width: `calc(${100 / n}% - 3px)`,
                        background: ev.busyOnly ? `repeating-linear-gradient(135deg, ${ev.color}, ${ev.color} 6px, ${ev.color}cc 6px, ${ev.color}cc 12px)` : ev.color,
                        color: textOn(ev.color),
                      }}
                      title={`${ev.title}, ${fmtRange(ev.s, ev.e)}`}
                    >
                      {short ? (
                        <p className="truncate text-[11px]"><span className="font-semibold">{ev.title}</span>, {fmtTime(ev.s)}</p>
                      ) : (
                        <>
                          <p className="truncate pt-0.5 text-xs font-semibold">{ev.title}</p>
                          <p className="truncate text-[11px] opacity-90">{fmtRange(ev.s, ev.e)}</p>
                          {!compact && ev.location && h > 56 && <p className="truncate text-[11px] opacity-90">{ev.location}</p>}
                        </>
                      )}
                      {ev.editable && sameDay(ev.s, new Date(+ev.e - 1)) && (
                        <span
                          className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
                          onPointerDown={(e) => {
                            if (e.button !== 0 || e.pointerType === "touch") return;
                            e.stopPropagation();
                            begin({ kind: "resize", ev, day: di, start: top, end: bottom, moved: false });
                          }}
                        />
                      )}
                    </div>
                  );
                })}
                {/* Drag preview */}
                {drag && drag.day === di && (drag.kind === "create" || drag.moved) && (() => {
                  let a: number, b: number, color: string, title: string;
                  if (drag.kind === "create") { a = Math.min(drag.a, drag.b); b = Math.max(drag.a, drag.b, a + 15); color = brand.colors.primary; title = "(No title)"; }
                  else if (drag.kind === "move") { a = drag.start; b = drag.start + drag.len; color = drag.ev.color; title = drag.ev.title; }
                  else { a = drag.start; b = drag.end; color = drag.ev.color; title = drag.ev.title; }
                  return (
                    <div className="pointer-events-none absolute left-0.5 right-1 z-10 rounded-md px-1.5 text-xs shadow-lg" style={{ top: (a / 60) * HOUR, height: ((b - a) / 60) * HOUR, background: color, color: textOn(color) }}>
                      <p className="truncate pt-0.5 font-semibold">{title}</p>
                      <p className="truncate text-[11px]">{fmtRange(atMinutes(day, a), atMinutes(day, b))}</p>
                    </div>
                  );
                })()}
                {today && (
                  <div className="pointer-events-none absolute inset-x-0 z-10" style={{ top: (( now.getHours() * 60 + now.getMinutes()) / 60) * HOUR }}>
                    <div className="relative h-0.5 bg-red-500"><span className="absolute -left-1.5 -top-[5px] h-3 w-3 rounded-full bg-red-500" /></div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function MonthView({
  range,
  anchor,
  events,
  now,
  onDay,
  onCreate,
  onOpen,
}: {
  range: { days: Date[] };
  anchor: Date;
  events: Shown[];
  now: Date;
  onDay: (d: Date) => void;
  onCreate: (d: Date) => void;
  onOpen: (ev: Shown, at: { x: number; y: number }) => void;
}) {
  const weeks = Array.from({ length: 6 }, (_, w) => range.days.slice(w * 7, w * 7 + 7));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid grid-cols-7 border-b border-slate-100">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <p key={d} className="py-1 text-center text-[11px] font-semibold uppercase text-slate-500">{d}</p>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-6">
        {weeks.map((week, wi) => (
          <div key={wi} className="grid min-h-0 grid-cols-7 border-b border-slate-100 last:border-b-0">
            {week.map((d) => {
              const list = events.filter((ev) => coversDay(ev, d)).sort((a, b) => Number(isAllDayRow(b)) - Number(isAllDayRow(a)) || +a.s - +b.s);
              const today = sameDay(d, now);
              const inMonth = d.getMonth() === anchor.getMonth();
              const max = 3;
              return (
                <div key={+d} className="flex min-h-0 cursor-pointer flex-col overflow-hidden border-l border-slate-100 p-0.5 first:border-l-0" onClick={(e) => e.target === e.currentTarget && onCreate(d)}>
                  <button type="button" onClick={() => onDay(d)} className={clsx("mx-auto mb-0.5 flex h-6 w-6 items-center justify-center rounded-full text-xs", today ? "bg-brand-600 font-semibold text-white" : inMonth ? "text-slate-800 hover:bg-slate-100" : "text-slate-400 hover:bg-slate-100")}>
                    {d.getDate()}
                  </button>
                  {list.slice(0, max).map((ev) =>
                    isAllDayRow(ev) ? (
                      <button key={ev.key} type="button" onClick={(e) => onOpen(ev, { x: e.clientX, y: e.clientY })} className="mb-0.5 truncate rounded px-1 text-left text-[11px] font-medium" style={{ background: ev.color, color: textOn(ev.color) }}>
                        {ev.title}
                      </button>
                    ) : (
                      <button key={ev.key} type="button" onClick={(e) => onOpen(ev, { x: e.clientX, y: e.clientY })} className="flex items-center gap-1 truncate rounded px-1 text-left text-[11px] hover:bg-slate-100">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: ev.color }} />
                        <span className="truncate">{fmtTime(ev.s)} {ev.title}</span>
                      </button>
                    ),
                  )}
                  {list.length > max && (
                    <button type="button" onClick={() => onDay(d)} className="px-1 text-left text-[11px] font-medium text-slate-600 hover:underline">{list.length - max} more</button>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function YearView({ anchor, events, now, onDay }: { anchor: Date; events: Shown[]; now: Date; onDay: (d: Date) => void }) {
  const counts = useMemo(() => {
    const m = new Map<string, { n: number; color: string }>();
    for (const ev of events) {
      for (let d = startOfDay(ev.s); +d < +ev.e; d = addDays(d, 1)) {
        const k = d.toDateString();
        const cur = m.get(k);
        m.set(k, { n: (cur?.n ?? 0) + 1, color: cur?.color ?? ev.color });
        if (+d > +ev.s + 40 * 86400000) break;
      }
    }
    return m;
  }, [events]);
  const y = anchor.getFullYear();
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-x-6 gap-y-4 overflow-y-auto p-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 12 }, (_, mi) => {
        const first = new Date(y, mi, 1);
        const start = addDays(first, -first.getDay());
        const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
        return (
          <div key={mi}>
            <p className="mb-1 pl-1 text-sm font-semibold text-slate-800">{first.toLocaleDateString("en-US", { month: "long" })}</p>
            <div className="grid grid-cols-7 text-center text-[10px] text-slate-500">
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i}>{d}</span>)}
            </div>
            <div className="grid grid-cols-7 text-center text-[11px]">
              {cells.map((d) => {
                const inMonth = d.getMonth() === mi;
                const c = inMonth ? counts.get(d.toDateString()) : undefined;
                const today = sameDay(d, now);
                return (
                  <button
                    key={+d}
                    type="button"
                    onClick={() => onDay(d)}
                    title={c ? `${c.n} event${c.n === 1 ? "" : "s"}` : undefined}
                    className={clsx("relative mx-auto my-0.5 flex h-6 w-6 items-center justify-center rounded-full", !inMonth && "invisible", today ? "bg-brand-600 font-semibold text-white" : c ? "bg-brand-50 font-semibold text-brand-700 hover:bg-brand-100" : "hover:bg-slate-100")}
                  >
                    {d.getDate()}
                    {c && !today && <span className="absolute bottom-0.5 h-1 w-1 rounded-full" style={{ background: c.color }} />}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

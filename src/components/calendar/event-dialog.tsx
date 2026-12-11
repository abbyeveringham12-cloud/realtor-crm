"use client";

import { useEffect, useRef, useState } from "react";
import { searchRecipientContacts, type RecipientOption } from "@/lib/actions";
import type { CalendarInfo } from "@/app/api/calendar/route";
import { EVENT_COLORS, addDays, fmtRange, fmtTime, minutesOf, parseWhen, sameDay, ymd, type Shown } from "./utils";

export type Draft = {
  id?: string;
  calendarId: string;
  originalCalendarId?: string;
  title: string;
  allDay: boolean;
  startDate: string;
  startMin: number;
  endDate: string;
  endMin: number;
  location: string;
  description: string;
  /** The description as loaded, so an unchanged one (which may hold Google's formatting) isn't rewritten. */
  descriptionLoaded?: string;
  guests: string[];
  meet: boolean;
  hadMeet: boolean;
  hadGuests: boolean;
  colorId: string | null;
  repeat: string;
  recurringEventId: string | null;
  originalStart?: string;
  transparency: "opaque" | "transparent";
  visibility: string;
};

const REPEATS: { value: string; label: (d: Date) => string; rule: (d: Date) => string[] }[] = [
  { value: "none", label: () => "Does not repeat", rule: () => [] },
  { value: "DAILY", label: () => "Daily", rule: () => ["RRULE:FREQ=DAILY"] },
  { value: "WEEKLY", label: (d) => `Weekly on ${d.toLocaleDateString("en-US", { weekday: "long" })}`, rule: () => ["RRULE:FREQ=WEEKLY"] },
  { value: "MONTHLY", label: (d) => `Monthly on day ${d.getDate()}`, rule: () => ["RRULE:FREQ=MONTHLY"] },
  { value: "YEARLY", label: (d) => `Annually on ${d.toLocaleDateString("en-US", { month: "long", day: "numeric" })}`, rule: () => ["RRULE:FREQ=YEARLY"] },
  { value: "WEEKDAYS", label: () => "Every weekday (Monday to Friday)", rule: () => ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"] },
];

function repeatOf(rec: string[] | null) {
  const r = rec?.find((x) => x.startsWith("RRULE:"));
  if (!r) return "none";
  if (/BYDAY=MO,TU,WE,TH,FR/.test(r)) return "WEEKDAYS";
  const f = /FREQ=(\w+)/.exec(r)?.[1];
  return f && REPEATS.some((x) => x.value === f) && !/INTERVAL=|COUNT=|UNTIL=|BYDAY=/.test(r) ? f : "custom";
}

/** Google descriptions can hold simple HTML; show them as plain text. */
export const plainText = (html: string | null) =>
  (html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();

export function draftFromEvent(ev: Shown, seriesRecurrence: string[] | null = null): Draft {
  const endShown = ev.allDay ? addDays(ev.e, -1) : ev.e;
  return {
    id: ev.id,
    calendarId: ev.calendarId,
    originalCalendarId: ev.calendarId,
    title: ev.title === "(No title)" ? "" : ev.title,
    allDay: ev.allDay,
    startDate: ymd(ev.s),
    startMin: minutesOf(ev.s),
    endDate: ymd(endShown),
    endMin: minutesOf(ev.e),
    location: ev.location ?? "",
    description: plainText(ev.description),
    descriptionLoaded: plainText(ev.description),
    guests: ev.attendees.map((a) => a.email),
    meet: !!ev.meetLink,
    hadMeet: !!ev.meetLink,
    hadGuests: ev.attendees.length > 0,
    colorId: ev.colorId,
    repeat: repeatOf(ev.recurrence ?? seriesRecurrence),
    recurringEventId: ev.recurringEventId,
    originalStart: ev.s.toISOString(),
    transparency: ev.transparency,
    visibility: ev.visibility,
  };
}

export function newDraft(calendarId: string, start: Date, end: Date, allDay = false): Draft {
  return {
    calendarId,
    title: "",
    allDay,
    startDate: ymd(start),
    startMin: minutesOf(start),
    endDate: ymd(allDay ? start : end),
    endMin: minutesOf(end),
    location: "",
    description: "",
    guests: [],
    meet: false,
    hadMeet: false,
    hadGuests: false,
    colorId: null,
    repeat: "none",
    recurringEventId: null,
    transparency: allDay ? "transparent" : "opaque",
    visibility: "default",
  };
}

const atMin = (date: string, min: number) => {
  const d = parseWhen(date, true);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, min);
};

/** The request body for the events API. */
export function draftPayload(d: Draft) {
  const start = atMin(d.startDate, d.allDay ? 0 : d.startMin);
  let end = atMin(d.endDate, d.allDay ? 0 : d.endMin);
  if (d.allDay) end = addDays(end, 1);
  else if (+end <= +start) end = new Date(+start + 30 * 60000);
  const rep = REPEATS.find((r) => r.value === d.repeat);
  return {
    calendarId: d.originalCalendarId ?? d.calendarId,
    moveTo: d.originalCalendarId && d.originalCalendarId !== d.calendarId ? d.calendarId : undefined,
    eventId: d.id,
    title: d.title.trim(),
    allDay: d.allDay,
    start: d.allDay ? ymd(start) : start.toISOString(),
    end: d.allDay ? ymd(end) : end.toISOString(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    location: d.location,
    description: d.descriptionLoaded !== undefined && d.description === d.descriptionLoaded ? undefined : d.description,
    guests: d.guests,
    meet: d.meet,
    hasMeet: d.hadMeet,
    hadGuests: d.hadGuests,
    colorId: d.colorId,
    recurrence: d.repeat === "custom" ? undefined : rep?.rule(start) ?? [],
    transparency: d.transparency,
    visibility: d.visibility,
    originalStart: d.originalStart,
    instance: !!d.recurringEventId,
  };
}

const TIMES = Array.from({ length: 96 }, (_, i) => i * 15);
const timeLabel = (m: number) => fmtTime(new Date(2000, 0, 1, 0, m));
const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="mt-1.5 h-5 w-5 shrink-0 text-slate-500" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
const ICONS = {
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  people: "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8",
  video: "M15 10l5-3v10l-5-3M3 7h12v10H3z",
  pin: "M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  lines: "M4 6h16M4 12h16M4 18h10",
  cal: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  x: "M6 6l12 12M18 6L6 18",
};

/** Google-Calendar-style box for adding or changing an event. */
export function EventDialog({
  draft: initial,
  calendars,
  colorOf,
  onClose,
  onSave,
  onDelete,
}: {
  draft: Draft;
  calendars: CalendarInfo[];
  colorOf: (calendarId: string) => string;
  onClose: () => void;
  onSave: (d: Draft, scope: "this" | "all") => Promise<string | null>;
  onDelete?: (scope: "this" | "all") => Promise<string | null>;
}) {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<null | "save" | "delete">(null);
  const [guestQ, setGuestQ] = useState("");
  const [suggest, setSuggest] = useState<RecipientOption[]>([]);
  const titleRef = useRef<HTMLInputElement>(null);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const writable = calendars.filter((c) => c.accessRole === "owner" || c.accessRole === "writer");
  const startDay = parseWhen(d.startDate, true);

  useEffect(() => titleRef.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    const q = guestQ.trim();
    if (q.length < 2) return setSuggest([]);
    const t = setTimeout(() => {
      searchRecipientContacts(q)
        .then((r) => setSuggest(r.filter((c) => c.email && !d.guests.includes(c.email.toLowerCase())).slice(0, 6)))
        .catch(() => setSuggest([]));
    }, 200);
    return () => clearTimeout(t);
  }, [guestQ, d.guests]);

  const addGuest = (email: string) => {
    const e = email.trim().toLowerCase();
    if (!EMAIL_RE.test(e) || d.guests.includes(e)) return false;
    set({ guests: [...d.guests, e] });
    setGuestQ("");
    setSuggest([]);
    return true;
  };

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    const err = await fn();
    setBusy(false);
    if (err) setError(err);
  };
  const save = (scope: "this" | "all") => run(() => onSave(d, scope));
  const del = (scope: "this" | "all") => run(() => onDelete!(scope));

  const changeStartDate = (v: string) => {
    if (!v) return;
    // Keep the length: move the end date by the same number of days.
    const shift = Math.round((+parseWhen(v, true) - +parseWhen(d.startDate, true)) / 86400000);
    set({ startDate: v, endDate: ymd(addDays(parseWhen(d.endDate, true), shift)) });
  };
  const changeStartMin = (m: number) => {
    const len = (+atMin(d.endDate, d.endMin) - +atMin(d.startDate, d.startMin)) / 60000;
    const end = new Date(+atMin(d.startDate, m) + Math.max(15, len) * 60000);
    set({ startMin: m, endDate: ymd(end), endMin: minutesOf(end) });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/30 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="relative w-full max-w-lg rounded-2xl bg-[#f0f4f9] p-5 shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (guestQ.trim() && !addGuest(guestQ)) return setError("That guest email doesn't look right.");
          if (d.recurringEventId && d.id) setAsk("save");
          else save("this");
        }}
      >
        <button type="button" aria-label="Close" onClick={onClose} className="absolute right-3 top-3 rounded-full p-1.5 text-slate-500 hover:bg-slate-200">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d={ICONS.x} /></svg>
        </button>
        <div className="space-y-4 pl-8 pr-6">
          <input
            ref={titleRef}
            value={d.title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder="Add title"
            className="w-full border-0 border-b-2 border-slate-300 bg-transparent pb-1 text-2xl outline-none focus:border-brand-500"
          />
        </div>
        <div className="mt-4 space-y-3 text-sm">
          <div className="flex gap-3">
            <Icon d={ICONS.clock} />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <input type="date" value={d.startDate} onChange={(e) => changeStartDate(e.target.value)} className="input w-auto py-1" aria-label="Start date" />
                {!d.allDay && (
                  <>
                    <select value={d.startMin} onChange={(e) => changeStartMin(Number(e.target.value))} className="input w-auto py-1" aria-label="Start time">
                      {TIMES.map((m) => <option key={m} value={m}>{timeLabel(m)}</option>)}
                    </select>
                    <span className="text-slate-500">–</span>
                    <select value={d.endMin} onChange={(e) => set({ endMin: Number(e.target.value) })} className="input w-auto py-1" aria-label="End time">
                      {TIMES.map((m) => <option key={m} value={m}>{timeLabel(m)}</option>)}
                    </select>
                  </>
                )}
                {(d.allDay || d.endDate !== d.startDate) && (
                  <>
                    {d.allDay && <span className="text-slate-500">–</span>}
                    <input type="date" value={d.endDate} min={d.startDate} onChange={(e) => e.target.value && set({ endDate: e.target.value })} className="input w-auto py-1" aria-label="End date" />
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={d.allDay} onChange={(e) => set({ allDay: e.target.checked, transparency: e.target.checked ? "transparent" : "opaque" })} />
                  All day
                </label>
                <select value={d.repeat} onChange={(e) => set({ repeat: e.target.value })} className="input w-auto py-1" aria-label="Repeat">
                  {REPEATS.map((r) => <option key={r.value} value={r.value}>{r.label(startDay)}</option>)}
                  {d.repeat === "custom" && <option value="custom">Custom (set in Google Calendar)</option>}
                </select>
              </div>
            </div>
          </div>

          <div className="flex gap-3">
            <Icon d={ICONS.people} />
            <div className="relative min-w-0 flex-1">
              <div className="flex flex-wrap gap-1.5">
                {d.guests.map((g) => (
                  <span key={g} className="flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-xs ring-1 ring-slate-300">
                    {g}
                    <button type="button" aria-label={`Remove ${g}`} className="text-slate-400 hover:text-red-600" onClick={() => set({ guests: d.guests.filter((x) => x !== g) })}>×</button>
                  </span>
                ))}
              </div>
              <input
                value={guestQ}
                onChange={(e) => setGuestQ(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === "," || e.key === "Tab") && guestQ.trim()) {
                    if (addGuest(guestQ) || e.key !== "Tab") e.preventDefault();
                  }
                }}
                placeholder="Add guests"
                className="mt-1 w-full border-0 bg-transparent py-1 outline-none placeholder:text-slate-600"
              />
              {suggest.length > 0 && (
                <ul className="absolute left-0 right-0 top-full z-10 mt-1 max-h-56 overflow-auto rounded-lg bg-white py-1 shadow-lg ring-1 ring-slate-200">
                  {suggest.map((c) => (
                    <li key={c.id}>
                      <button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-brand-50" onClick={() => addGuest(c.email!)}>
                        <span className="font-medium">{c.name}</span> <span className="text-slate-500">{c.email}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="flex gap-3">
            <Icon d={ICONS.video} />
            {d.meet ? (
              <div className="flex flex-1 items-center gap-2 py-1">
                <span className="font-medium text-brand-700">{d.hadMeet ? "Google Meet video call" : "Google Meet link will be added"}</span>
                <button type="button" className="text-xs text-slate-500 hover:text-red-600" onClick={() => set({ meet: false })}>Remove</button>
              </div>
            ) : (
              <button type="button" className="rounded-md bg-brand-600 px-3 py-1.5 font-medium text-white hover:bg-brand-700" onClick={() => set({ meet: true })}>
                Add Google Meet video conferencing
              </button>
            )}
          </div>

          <div className="flex gap-3">
            <Icon d={ICONS.pin} />
            <input value={d.location} onChange={(e) => set({ location: e.target.value })} placeholder="Add location" className="w-full border-0 bg-transparent py-1 outline-none placeholder:text-slate-600" />
          </div>

          <div className="flex gap-3">
            <Icon d={ICONS.lines} />
            <textarea
              value={d.description}
              onChange={(e) => set({ description: e.target.value })}
              placeholder="Add description"
              rows={d.description ? 4 : 1}
              className="w-full resize-y rounded-md border-0 bg-transparent py-1 outline-none placeholder:text-slate-600 focus:bg-white focus:px-2"
            />
          </div>

          <div className="flex gap-3">
            <Icon d={ICONS.cal} />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="h-3 w-3 rounded-full" style={{ background: d.colorId ? EVENT_COLORS[d.colorId]?.hex : colorOf(d.calendarId) }} />
                <select value={d.calendarId} onChange={(e) => set({ calendarId: e.target.value })} className="input w-auto max-w-[14rem] py-1" aria-label="Calendar" disabled={!!d.recurringEventId}>
                  {writable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select value={d.transparency} onChange={(e) => set({ transparency: e.target.value as Draft["transparency"] })} className="input w-auto py-1" aria-label="Show as">
                  <option value="opaque">Busy</option>
                  <option value="transparent">Free</option>
                </select>
                <select value={d.visibility} onChange={(e) => set({ visibility: e.target.value })} className="input w-auto py-1" aria-label="Visibility">
                  <option value="default">Default visibility</option>
                  <option value="public">Public</option>
                  <option value="private">Private</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Event colour">
                <button type="button" title="Calendar colour" onClick={() => set({ colorId: null })} className={`h-5 w-5 rounded-full ring-offset-1 ${d.colorId === null ? "ring-2 ring-slate-700" : ""}`} style={{ background: colorOf(d.calendarId) }} />
                {Object.entries(EVENT_COLORS).map(([id, c]) => (
                  <button key={id} type="button" title={c.name} onClick={() => set({ colorId: id })} className={`h-5 w-5 rounded-full ring-offset-1 ${d.colorId === id ? "ring-2 ring-slate-700" : ""}`} style={{ background: c.hex }} />
                ))}
              </div>
            </div>
          </div>
        </div>

        {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        {ask ? (
          <div className="mt-4 rounded-lg bg-white p-3 text-sm ring-1 ring-slate-200">
            <p className="font-medium">{ask === "save" ? "Change repeating event" : "Delete repeating event"}</p>
            <div className="mt-2 flex flex-wrap justify-end gap-2">
              <button type="button" className="btn" onClick={() => setAsk(null)}>Cancel</button>
              <button type="button" disabled={busy} className="btn" onClick={() => (ask === "save" ? save("this") : del("this"))}>This event</button>
              <button type="button" disabled={busy} className="btn-primary" onClick={() => (ask === "save" ? save("all") : del("all"))}>All events</button>
            </div>
          </div>
        ) : (
          <div className="mt-5 flex items-center justify-end gap-2">
            {onDelete && (
              <button type="button" disabled={busy} className="mr-auto text-sm text-slate-600 hover:text-red-600" onClick={() => (d.recurringEventId ? setAsk("delete") : del("this"))}>
                Delete
              </button>
            )}
            <button type="submit" disabled={busy} className="rounded-full bg-brand-600 px-6 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

const RESPONSE: Record<string, string> = { accepted: "Yes", declined: "No", tentative: "Maybe", needsAction: "Awaiting" };

/** The card that opens when an event is clicked: details, Join with Google Meet, Edit, Delete. */
export function EventPopover({
  ev,
  calendarName,
  at,
  onClose,
  onEdit,
  onDelete,
}: {
  ev: Shown;
  calendarName: string;
  at: { x: number; y: number };
  onClose: () => void;
  onEdit?: () => void;
  onDelete?: (scope: "this" | "all") => Promise<string | null>;
}) {
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    const left = vw < 640 ? (vw - w) / 2 : Math.min(Math.max(8, at.x + 12), vw - w - 8);
    const top = Math.min(Math.max(8, at.y - 40), vh - h - 8);
    setPos({ left, top });
  }, [at]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    window.addEventListener("keydown", onKey);
    const t = setTimeout(() => window.addEventListener("mousedown", onDown), 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [onClose]);

  const del = async (scope: "this" | "all") => {
    setBusy(true);
    const err = await onDelete!(scope);
    setBusy(false);
    if (err) setError(err);
  };

  const endShown = ev.allDay ? addDays(ev.e, -1) : ev.e;
  const when = ev.allDay
    ? sameDay(ev.s, endShown)
      ? ev.s.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })
      : `${ev.s.toLocaleDateString("en-US", { month: "long", day: "numeric" })} – ${endShown.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`
    : sameDay(ev.s, ev.e)
      ? `${ev.s.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })} · ${fmtRange(ev.s, ev.e)}`
      : `${ev.s.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${fmtTime(ev.s)} – ${ev.e.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${fmtTime(ev.e)}`;

  const btn = "rounded-full p-2 text-slate-600 hover:bg-slate-200";
  return (
    <div ref={ref} className="fixed z-50 w-[min(26rem,calc(100vw-1rem))] rounded-2xl bg-[#f0f4f9] p-4 text-sm shadow-2xl" style={pos ?? { left: -9999, top: 0 }} role="dialog" aria-label={ev.title}>
      <div className="flex justify-end gap-0.5">
        {onEdit && (
          <button type="button" title="Edit event" className={btn} onClick={onEdit}>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" /></svg>
          </button>
        )}
        {onDelete && (
          <button type="button" title="Delete event" className={btn} disabled={busy} onClick={() => (ev.recurringEventId ? setAsk(true) : del("this"))}>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" /></svg>
          </button>
        )}
        {ev.htmlLink && (
          <a href={ev.htmlLink} target="_blank" rel="noreferrer" title="Open in Google Calendar" className={btn}>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" /></svg>
          </a>
        )}
        <button type="button" title="Close" className={btn} onClick={onClose}>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d={ICONS.x} /></svg>
        </button>
      </div>
      <div className="flex gap-3">
        <span className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded" style={{ background: ev.color }} />
        <div className="min-w-0">
          <p className="break-words text-xl">{ev.title}</p>
          <p className="mt-0.5 text-slate-700">{when}</p>
          {ev.recurringEventId && <p className="text-xs text-slate-500">Repeating event</p>}
        </div>
      </div>
      {ev.meetLink && (
        <div className="mt-3 flex items-center gap-3">
          <Icon d={ICONS.video} />
          <a href={ev.meetLink} target="_blank" rel="noreferrer" className="rounded-full bg-brand-600 px-4 py-1.5 font-semibold text-white hover:bg-brand-700">Join with Google Meet</a>
        </div>
      )}
      {ev.location && (
        <div className="mt-2 flex gap-3">
          <Icon d={ICONS.pin} />
          <p className="mt-1 break-words">{/^https?:\/\//.test(ev.location) ? <a href={ev.location} target="_blank" rel="noreferrer" className="text-brand-700 underline">{ev.location}</a> : ev.location}</p>
        </div>
      )}
      {ev.attendees.length > 0 && (
        <div className="mt-2 flex gap-3">
          <Icon d={ICONS.people} />
          <div className="mt-1 min-w-0">
            <p className="font-medium">{ev.attendees.length} guest{ev.attendees.length === 1 ? "" : "s"}</p>
            <ul className="mt-1 max-h-32 space-y-0.5 overflow-auto">
              {ev.attendees.map((a) => (
                <li key={a.email} className="truncate">
                  {a.name ?? a.email}
                  {a.organizer && <span className="text-slate-500"> · Organizer</span>}
                  <span className="text-xs text-slate-500"> · {RESPONSE[a.response] ?? a.response}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {ev.description && (
        <div className="mt-2 flex gap-3">
          <Icon d={ICONS.lines} />
          <div className="mt-1 max-h-40 min-w-0 overflow-auto whitespace-pre-wrap break-words">{plainText(ev.description)}</div>
        </div>
      )}
      <div className="mt-2 flex gap-3">
        <Icon d={ICONS.cal} />
        <p className="mt-1">{calendarName}{ev.busyOnly && <span className="text-slate-500"> · only free/busy is shared</span>}</p>
      </div>
      {error && <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-red-700">{error}</p>}
      {ask && (
        <div className="mt-3 rounded-lg bg-white p-3 ring-1 ring-slate-200">
          <p className="font-medium">Delete repeating event</p>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <button type="button" className="btn" onClick={() => setAsk(false)}>Cancel</button>
            <button type="button" disabled={busy} className="btn" onClick={() => del("this")}>This event</button>
            <button type="button" disabled={busy} className="btn-primary" onClick={() => del("all")}>All events</button>
          </div>
        </div>
      )}
    </div>
  );
}

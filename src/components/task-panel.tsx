"use client";

import clsx from "clsx";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { contactDealsFor, deleteActivity, type RecipientOption, saveTask, searchRecipientContacts, toggleTask } from "@/lib/actions";
import { combine, duePresets, friendlyDate, friendlyTime, hm, PRIORITIES, REMINDERS, REPEATS, TASK_TYPES, ymd } from "@/lib/due";
import { FloatingPanel } from "./floating-panel";
import { Picker } from "./picker";
import type { RecordContext } from "./record-context";
import { RichText } from "./rich-text";
import type { TimelineItem } from "./timeline";

/** Create or edit a task, laid out like HubSpot's task panel. */
export function TaskPanel({
  task,
  ctx,
  onClose,
  pickContact,
  contactName,
  dealName,
}: {
  task?: TimelineItem | null;
  ctx: RecordContext;
  onClose: () => void;
  /** Tasks page: no record to tag automatically, so the contact can be searched for (optional). */
  pickContact?: boolean;
  /** Names of the task's current contact and deal, when the caller knows them (Tasks page). */
  contactName?: string | null;
  dealName?: string | null;
}) {
  const editing = !!task;
  // Editing an existing task: the contact can be searched for and changed, from any page.
  const search = !!pickContact || editing;
  const presets = useMemo(() => duePresets(), []);
  const initialDue = task?.dueAt ? new Date(task.dueAt) : null;
  const [title, setTitle] = useState(task?.subject ?? "");
  const [date, setDate] = useState(initialDue ? ymd(initialDue) : editing ? "" : ymd(presets.find((p) => p.key === "b3")!.date));
  const [time, setTime] = useState(initialDue ? hm(initialDue) : "08:00");
  const [presetKey, setPresetKey] = useState<string>(editing ? "custom" : "b3");
  const initialReminder = (() => {
    if (!task?.reminderAt || !task.dueAt) return "";
    const mins = Math.round((new Date(task.dueAt).getTime() - new Date(task.reminderAt).getTime()) / 60000);
    return REMINDERS.find((r) => r.minutes === mins)?.key ?? "0";
  })();
  const [reminder, setReminder] = useState<string>(initialReminder);
  const [repeatOn, setRepeatOn] = useState(!!task?.repeat);
  const [repeat, setRepeat] = useState<string>(task?.repeat ?? "1:week");
  const [taskType, setTaskType] = useState<string>(task?.taskType ?? "todo");
  const [priority, setPriority] = useState<string>(task?.priority ?? "");
  const [queue, setQueue] = useState(task?.queue ?? "");
  const [ownerId, setOwnerId] = useState(task?.ownerId ?? ctx.me.id);
  const [contactId, setContactId] = useState<string>(task ? (task.contactId ?? "") : (ctx.contact?.id ?? ""));
  const [dealId, setDealId] = useState<string>(task ? (task.dealId ?? "") : (ctx.dealId ?? ""));
  const [assocOpen, setAssocOpen] = useState(!!pickContact);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(() => {
    const id = task?.contactId;
    if (!id) return null;
    return { id, name: contactName ?? (ctx.contact?.id === id ? ctx.contact.name : "Current contact") };
  });
  const [pickedDeals, setPickedDeals] = useState<{ id: string; name: string }[]>([]);
  // Google Calendar: on for tasks already there; new tasks follow the last choice (on by default).
  const [gcal, setGcal] = useState<boolean>(() =>
    editing ? !!(task?.metadata as { gcal?: unknown } | null)?.gcal : typeof window === "undefined" || localStorage.getItem("task-gcal") !== "0",
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const dueIso = combine(date, time);
  const reminderMinutes = REMINDERS.find((r) => r.key === reminder)?.minutes ?? null;
  const reminderIso = dueIso && reminderMinutes !== null ? new Date(new Date(dueIso).getTime() - reminderMinutes * 60000).toISOString() : null;
  const assocCount = (contactId ? 1 : 0) + (dealId ? 1 : 0);
  const baseDeals = search ? pickedDeals : ctx.deals;
  const dealOptions = baseDeals.some((d) => d.id === dealId) || !dealId ? baseDeals : [...baseDeals, { id: dealId, name: dealName ?? "Current deal" }];
  // Editing: list the linked contact's deals so the deal can be changed too.
  const initialContact = task?.contactId;
  useEffect(() => {
    if (!initialContact) return;
    contactDealsFor(initialContact).then(setPickedDeals).catch(() => {});
  }, [initialContact]);
  const chooseContact = (c: { id: string; name: string } | null) => {
    setPicked(c);
    setContactId(c?.id ?? "");
    setDealId("");
    setPickedDeals([]);
    if (!c) return;
    // Link the contact's deal too: their open deal if they have one.
    contactDealsFor(c.id)
      .then((ds) => {
        setPickedDeals(ds);
        const open = ds.find((d) => d.open);
        if (open) setDealId(open.id);
      })
      .catch(() => {});
  };

  const dueLabel = presetKey !== "custom" ? presets.find((p) => p.key === presetKey)?.label : friendlyDate(date);
  const userOptions = ctx.users.map((u) => ({ key: u.id, label: u.name }));
  if (!userOptions.some((u) => u.key === ownerId)) userOptions.push({ key: ownerId, label: "Unknown user" });

  const submit = () => {
    setError(null);
    if (!title.trim()) return setError("Enter a task title");
    const fd = new FormData(document.getElementById("task-form") as HTMLFormElement);
    start(async () => {
      try {
        const res = await saveTask(fd);
        if (!editing) localStorage.setItem("task-gcal", gcal ? "1" : "0");
        // The task is saved either way; say why it isn't on the calendar.
        if (res.calendarError) alert(`Task saved, but not added to Google Calendar: ${res.calendarError}`);
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message.split("\n")[0]! : "Couldn't save the task");
      }
    });
  };

  return (
    <FloatingPanel
      title="Task"
      onClose={onClose}
      footer={
        <div className="flex items-center gap-3">
          <button type="button" onClick={submit} disabled={pending || !title.trim()} className="btn-primary rounded-full px-5 py-2">
            {pending ? "Saving…" : editing ? "Save" : "Create task"}
          </button>
          {editing && (
            <>
              <button
                type="button"
                disabled={pending}
                onClick={() => start(async () => { await toggleTask(task!.id); onClose(); })}
                className="btn-secondary rounded-full px-4 py-2"
              >
                {task!.completedAt ? "Reopen" : "Mark complete"}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => { if (confirm("Delete this task?")) start(async () => { await deleteActivity(task!.id); onClose(); }); }}
                className="btn-danger ml-auto"
              >
                Delete
              </button>
            </>
          )}
          {error && <span className="text-sm text-red-600">{error}</span>}
        </div>
      }
    >
      <form id="task-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {task && <input type="hidden" name="id" value={task.id} />}
        <input type="hidden" name="dueAt" value={dueIso ?? ""} />
        <input type="hidden" name="reminderAt" value={reminderIso ?? ""} />
        <input type="hidden" name="repeat" value={repeatOn ? repeat : ""} />
        <input type="hidden" name="taskType" value={taskType} />
        <input type="hidden" name="priority" value={priority} />
        <input type="hidden" name="ownerId" value={ownerId} />
        <input type="hidden" name="contactId" value={contactId} />
        <input type="hidden" name="dealId" value={dealId} />
        <input type="hidden" name="gcal" value={gcal ? "on" : ""} />

        <div className="space-y-5 border-b border-slate-200 px-5 py-5">
          <input
            name="subject"
            autoFocus={!editing}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Enter a task title"
            className="w-full text-base outline-none placeholder:text-slate-400"
          />
          <div className="flex flex-wrap gap-x-10 gap-y-4">
            <Field label="Due date">
              <div className="flex items-center gap-4">
                <Picker
                  value={presetKey}
                  label={dueLabel}
                  options={[...presets.map((p) => ({ key: p.key, label: p.label })), { key: "none", label: "No due date" }]}
                  onChange={(k) => {
                    setPresetKey(k === "none" ? "custom" : k);
                    if (k === "none") return setDate("");
                    const p = presets.find((x) => x.key === k);
                    if (p) setDate(ymd(p.date));
                  }}
                >
                  {(close) => (
                    <div className="border-t border-slate-100 px-4 py-2">
                      <label className="label">Custom date</label>
                      <input
                        type="date"
                        value={date}
                        onChange={(e) => { setDate(e.target.value); setPresetKey("custom"); close(); }}
                        className="input"
                      />
                    </div>
                  )}
                </Picker>
                {date && (
                  <label className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <svg viewBox="0 0 20 20" className="size-4 text-slate-500" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="10" cy="10" r="7.5" /><path d="M10 6v4l2.5 2" /></svg>
                    <span className="sr-only">Time</span>
                    <span className="relative">
                      {friendlyTime(time)}
                      <input type="time" value={time} onChange={(e) => setTime(e.target.value || "08:00")} className="absolute inset-0 cursor-pointer opacity-0" />
                    </span>
                  </label>
                )}
              </div>
            </Field>
            <Field label="Reminder">
              <Picker value={reminder} options={REMINDERS.map((r) => ({ key: r.key, label: r.label }))} onChange={setReminder} />
              {reminder && !date && <p className="mt-1 text-xs text-amber-600">Set a due date for the reminder</p>}
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={repeatOn} onChange={(e) => setRepeatOn(e.target.checked)} className="size-4 accent-brand-600" />
              Set to repeat
            </label>
            {repeatOn && <Picker value={repeat} options={REPEATS} onChange={setRepeat} />}
            {repeatOn && <span className="text-xs text-slate-500">The next one is created when you complete this one.</span>}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={gcal} onChange={(e) => setGcal(e.target.checked)} className="size-4 accent-brand-600" />
              Add to Google Calendar
            </label>
            {gcal && (
              <span className={clsx("text-xs", date ? "text-slate-500" : "text-amber-600")}>
                {date ? "30-minute block at the due time, with the contact's details." : "Set a due date to add it to the calendar"}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-x-8 gap-y-4 border-b border-slate-200 px-5 py-4">
          <Field label="Task Type">
            <Picker value={taskType} options={TASK_TYPES} onChange={setTaskType} />
          </Field>
          <Field label="Priority">
            <Picker value={priority} options={PRIORITIES} onChange={setPriority} />
          </Field>
          <Field label="Queue">
            <input
              name="queue"
              list="task-queues"
              value={queue}
              onChange={(e) => setQueue(e.target.value)}
              placeholder="None"
              className="w-28 rounded border-0 bg-transparent p-0 text-sm font-semibold text-slate-900 outline-none placeholder:text-slate-900 focus:ring-0"
            />
            <datalist id="task-queues">
              {ctx.queues.map((q) => <option key={q} value={q} />)}
            </datalist>
          </Field>
          <Field label="Assigned to">
            <Picker value={ownerId} options={userOptions} onChange={setOwnerId} />
          </Field>
        </div>

        <div className="px-5 py-3">
          <RichText name="bodyHtml" initialHtml={task?.bodyHtml ?? (task?.body ? escapeText(task.body) : "")} placeholder="Add notes…" minHeight={110} />
        </div>

        <div className="relative border-t border-slate-200 px-5 py-3">
          <button type="button" onClick={() => setAssocOpen((o) => !o)} className="flex items-center gap-1 text-sm font-semibold">
            Associated with {assocCount} record{assocCount === 1 ? "" : "s"}
            <svg viewBox="0 0 10 6" className={clsx("size-2.5 fill-current transition-transform", assocOpen && "rotate-180")}><path d="M0 0h10L5 6z" /></svg>
          </button>
          {assocOpen && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {search ? (
                <div>
                  <label className="label">Contact</label>
                  <ContactSearch value={picked} onChange={chooseContact} />
                </div>
              ) : (
              <div>
                <label className="label">Contact</label>
                <select value={contactId} onChange={(e) => setContactId(e.target.value)} className="input">
                  <option value="">None</option>
                  {ctx.contact && <option value={ctx.contact.id}>{ctx.contact.name}</option>}
                  {contactId && contactId !== ctx.contact?.id && <option value={contactId}>Current contact</option>}
                </select>
              </div>
              )}
              <div>
                <label className="label">Deal</label>
                <select value={dealId} onChange={(e) => setDealId(e.target.value)} className="input" disabled={search && !contactId && !dealId}>
                  <option value="">{search && !contactId && !dealId ? "Pick a contact first" : "None"}</option>
                  {dealOptions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            </div>
          )}
        </div>
      </form>
    </FloatingPanel>
  );
}

/** Type to find a contact; leave empty for a general task. */
function ContactSearch({ value, onChange }: { value: { id: string; name: string } | null; onChange: (c: { id: string; name: string } | null) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<RecipientOption[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">
        <span className="truncate font-medium">{value.name}</span>
        <button type="button" onClick={() => onChange(null)} className="text-slate-400 hover:text-slate-700" aria-label="Remove contact">×</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <input
        value={q}
        placeholder="None (general task). Type to search…"
        className="input"
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          const v = e.target.value;
          setQ(v);
          setOpen(true);
          if (timer.current) clearTimeout(timer.current);
          if (!v.trim()) return setResults([]);
          timer.current = setTimeout(() => searchRecipientContacts(v).then(setResults).catch(() => {}), 200);
        }}
      />
      {open && results.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onChange({ id: r.id, name: r.name }); setQ(""); setResults([]); }}
                className="block w-full px-3 py-1.5 text-left hover:bg-slate-100"
              >
                <span className="font-medium">{r.name}</span>
                {r.email && <span className="ml-2 text-xs text-slate-500">{r.email}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-sm text-slate-500">{label}</p>
      {children}
    </div>
  );
}

export function escapeText(s: string) {
  return s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!).replace(/\n/g, "<br>");
}

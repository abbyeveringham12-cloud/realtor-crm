"use client";

import { brand, noFirstNameGroups } from "@brand";
import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { deleteSequence, duplicateSequence, saveSequence } from "@/lib/sequence-actions";
import { delayLabel, minutesLabel, type SequenceSettings } from "@/lib/sequence-schedule";
import { MERGE_FIELDS } from "@/lib/merge-fields";
import { RichText } from "./rich-text";

type Kind = "email" | "sms" | "task";
export type StepDraft = {
  id: string | null;
  /** Client-only key so React keeps each card's editor when steps move. */
  key?: string;
  kind: Kind;
  delayDays: number;
  delayHours: number;
  sameThread: boolean;
  subject: string | null;
  body: string;
  templateId: string | null;
  taskType: string | null;
  taskPriority: string | null;
  approval: boolean;
};
type Stats = Record<string, { sent: number; opened: number; clicked: number; replied: number; booked: number; failed: number }>;
type TemplateOpt = { id: string; kind: "email" | "sms"; name: string; subject: string | null; body: string };

const KIND: Record<Kind, { label: string; icon: string; tint: string }> = {
  email: { label: "Email", icon: "✉", tint: "bg-brand-50 text-brand-700" },
  sms: { label: "Text", icon: "💬", tint: "bg-emerald-50 text-emerald-700" },
  task: { label: "Task", icon: "☑", tint: "bg-amber-50 text-amber-700" },
};

const TIMES = Array.from({ length: 48 }, (_, i) => i * 30);
let keySeq = 0;
const newKey = () => `k${++keySeq}`;

function blankStep(kind: Kind, first: boolean): StepDraft {
  return {
    id: null,
    key: newKey(),
    kind,
    delayDays: first ? 0 : kind === "task" ? 2 : 3,
    delayHours: 0,
    sameThread: true,
    subject: kind === "task" ? "Call {first_name} to follow up" : null,
    body: "",
    templateId: null,
    taskType: kind === "task" ? "call" : null,
    taskPriority: kind === "task" ? "medium" : null,
    approval: false,
  };
}

/** Build or edit a sequence: steps with waits, auto-enroll stages, timing and auto-stop settings. */
export function SequenceEditor({
  sequence,
  steps: initialSteps,
  defaults,
  stats,
  stages,
  users,
  templates,
}: {
  sequence: { id: string; name: string; description: string | null; active: boolean; triggerStageIds: string[]; senderId: string | null; settings: SequenceSettings } | null;
  steps: StepDraft[];
  defaults: SequenceSettings;
  stats: Stats;
  stages: { id: string; label: string }[];
  users: { id: string; name: string; gmail: boolean }[];
  templates: TemplateOpt[];
}) {
  const router = useRouter();
  const [name, setName] = useState(sequence?.name ?? "");
  const [description, setDescription] = useState(sequence?.description ?? "");
  const [active, setActive] = useState(sequence?.active ?? true);
  const [triggers, setTriggers] = useState<string[]>(sequence?.triggerStageIds ?? []);
  const [senderId, setSenderId] = useState<string | null>(sequence?.senderId ?? null);
  const [settings, setSettings] = useState<SequenceSettings>(sequence?.settings ?? defaults);
  const [steps, setSteps] = useState<StepDraft[]>(() =>
    initialSteps.length ? initialSteps.map((s) => ({ ...s, key: newKey() })) : [{ ...blankStep("email", true), subject: "", body: "<p>Hi {first_name},</p><p></p>" }],
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const lastField = useRef<HTMLElement | null>(null);

  const set = <K extends keyof SequenceSettings>(k: K, v: SequenceSettings[K]) => {
    setSettings((s) => ({ ...s, [k]: v }));
    setSaved(false);
  };
  const patchStep = (i: number, p: Partial<StepDraft>) => {
    setSteps((list) => list.map((s, j) => (j === i ? { ...s, ...p } : s)));
    setSaved(false);
  };
  const move = (i: number, d: -1 | 1) =>
    setSteps((list) => {
      const j = i + d;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  const insertField = (key: string) => {
    const el = lastField.current;
    if (!el || !document.contains(el)) return;
    el.focus();
    document.execCommand("insertText", false, `{${key}}`);
  };

  const save = () => {
    setError(null);
    setSaved(false);
    start(async () => {
      const r = await saveSequence({
        id: sequence?.id ?? null,
        name,
        description,
        active,
        triggerStageIds: triggers,
        senderId,
        settings,
        steps: steps.map(({ key: _k, ...s }) => s),
      });
      if (!r.ok) return setError(r.error);
      setSaved(true);
      if (!sequence) router.push(`/templates/sequences?id=${r.id}`);
      else router.refresh();
    });
  };

  return (
    <div
      className="space-y-4"
      onFocusCapture={(e) => {
        const t = e.target as HTMLElement;
        if (t.dataset.merge === "1" || t.getAttribute("role") === "textbox") lastField.current = t;
      }}
    >
      {/* Name and on/off */}
      <div className="card space-y-3 p-5">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <label className="label">Sequence name</label>
            <input value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} placeholder="e.g. New lead follow-up" className="input" autoFocus={!sequence} />
          </div>
          <label className="mt-6 flex cursor-pointer select-none items-center gap-2 text-sm font-medium">
            <span className={clsx("relative inline-flex h-6 w-11 items-center rounded-full transition", active ? "bg-brand-600" : "bg-slate-300")}>
              <input type="checkbox" className="sr-only" checked={active} onChange={(e) => { setActive(e.target.checked); setSaved(false); }} />
              <span className={clsx("inline-block size-5 rounded-full bg-white shadow transition", active ? "translate-x-5" : "translate-x-0.5")} />
            </span>
            {active ? "On" : "Off"}
          </label>
        </div>
        <div>
          <label className="label">Description (optional)</label>
          <input value={description} onChange={(e) => { setDescription(e.target.value); setSaved(false); }} placeholder="What it's for, e.g. leads who haven't booked a call" className="input" />
        </div>
      </div>

      {/* Enrollment */}
      <div className="card space-y-3 p-5">
        <h2 className="text-sm font-semibold">Who gets it</h2>
        <div>
          <p className="label">Enroll automatically when a deal enters these stages</p>
          <div className="flex flex-wrap gap-1.5">
            {stages.map((s) => {
              const on = triggers.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => { setTriggers((t) => (on ? t.filter((x) => x !== s.id) : [...t, s.id])); setSaved(false); }}
                  className={clsx("rounded-full border px-3 py-1 text-xs", on ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white text-slate-600 hover:border-brand-500")}
                >
                  {on ? "✓ " : ""}
                  {s.label}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {triggers.length
              ? "Only deals that move into these stages from now on are enrolled. You can still enroll anyone by hand from a contact or deal, or below."
              : "None picked: people are only enrolled by hand (from a contact, a deal, or the Enroll button below)."}
          </p>
        </div>
        <div className="max-w-sm">
          <label className="label">Send from</label>
          <select value={senderId ?? ""} onChange={(e) => { setSenderId(e.target.value || null); setSaved(false); }} className="input">
            <option value="">The person who enrolls them (automatic: the deal owner)</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
                {u.gmail ? "" : " (Gmail not connected)"}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Steps */}
      <div className="card p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold">Steps</h2>
          <div className="ml-auto flex flex-wrap items-center gap-1">
            <span className="mr-1 text-xs text-slate-500">Insert field:</span>
            {MERGE_FIELDS.filter((f) => !["email", "phone"].includes(f.key)).map((f) => (
              <button
                key={f.key}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertField(f.key)}
                className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[11px] hover:border-brand-500 hover:text-brand-700"
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <p className="mb-4 text-xs text-slate-500">
          Fields fill in for each person. Add a fallback after a bar for when it&apos;s blank, e.g. <code className="rounded bg-slate-100 px-1">{"{first_name|there}"}</code>.
          {noFirstNameGroups.length > 0 && " Contacts in the groups listed under noFirstNameGroups in brand.config.ts never get their first name (the fallback is used)."}
        </p>

        <ol className="space-y-0">
          {steps.map((s, i) => (
            <li key={s.key ?? s.id ?? i}>
              <DelayRow step={s} first={i === 0} settings={settings} onChange={(p) => patchStep(i, p)} />
              <StepCard
                index={i}
                count={steps.length}
                step={s}
                stats={s.id ? stats[s.id] : undefined}
                templates={templates}
                onChange={(p) => patchStep(i, p)}
                onMove={(d) => move(i, d)}
                onRemove={() => {
                  if (s.id && !confirm("Remove this step? People who haven't reached it yet will skip it.")) return;
                  setSteps((list) => list.filter((_, j) => j !== i));
                  setSaved(false);
                }}
              />
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
          <span className="text-sm text-slate-500">Add a step:</span>
          {(["email", "sms", "task"] as const).map((k) => (
            <button key={k} type="button" onClick={() => { setSteps((l) => [...l, blankStep(k, l.length === 0)]); setSaved(false); }} className="rounded-full border border-brand-200 bg-white px-3 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50">
              + {KIND[k].label}
            </button>
          ))}
        </div>
      </div>

      {/* Settings */}
      <div className="card grid gap-5 p-5 md:grid-cols-2">
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">When steps go out</h2>
          <div className="flex rounded-full border border-slate-300 bg-white p-0.5 text-sm">
            {(["business", "every"] as const).map((d) => (
              <button key={d} type="button" onClick={() => set("days", d)} className={clsx("flex-1 rounded-full px-3 py-1", settings.days === d ? "bg-brand-navy text-white" : "text-slate-600")}>
                {d === "business" ? "Business days" : "Every day"}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-slate-500">Between</span>
            <select className="input w-auto py-1" value={settings.windowStart} onChange={(e) => set("windowStart", Number(e.target.value))}>
              {TIMES.filter((t) => t < settings.windowEnd).map((t) => <option key={t} value={t}>{minutesLabel(t)}</option>)}
            </select>
            <span className="text-slate-500">and</span>
            <select className="input w-auto py-1" value={settings.windowEnd} onChange={(e) => set("windowEnd", Number(e.target.value))}>
              {[...TIMES.slice(1), 1440].filter((t) => t > settings.windowStart).map((t) => <option key={t} value={t}>{t === 1440 ? "Midnight" : minutesLabel(t)}</option>)}
            </select>
          </div>
          <p className="text-xs text-slate-500">{brand.timeZoneLabel}. Anything due outside these hours waits for the next opening.</p>
          <Check checked={settings.skipHolidays} onChange={(v) => set("skipHolidays", v)} label="Skip statutory holidays" />
          <div className="flex items-center gap-2 text-sm">
            <Check checked={settings.dailyLimit !== null} onChange={(v) => set("dailyLimit", v ? 50 : null)} label="Send at most" />
            <input
              type="number"
              min={1}
              max={500}
              disabled={settings.dailyLimit === null}
              value={settings.dailyLimit ?? ""}
              onChange={(e) => set("dailyLimit", Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
              className="input w-20 py-1"
            />
            <span className="text-slate-600">emails and texts a day</span>
          </div>
        </div>
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">Stop automatically when</h2>
          <Check checked={settings.stopOnReply} onChange={(v) => set("stopOnReply", v)} label="They reply by email or text" />
          <Check checked={settings.stopOnMeeting} onChange={(v) => set("stopOnMeeting", v)} label="They book a meeting on your booking page" />
          <Check checked={settings.stopOnStageChange} onChange={(v) => set("stopOnStageChange", v)} label="Their deal moves to another stage" />
          <Check checked={settings.stopOnClosed} onChange={(v) => set("stopOnClosed", v)} label="Their deal is won or lost" />
          <h2 className="pt-2 text-sm font-semibold">Other</h2>
          <Check checked={settings.track} onChange={(v) => set("track", v)} label="Track email opens and clicks" />
          <Check checked={settings.taskEmails} onChange={(v) => set("taskEmails", v)} label="Email the owner when a task step comes due" />
        </div>
      </div>

      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
        <button type="button" onClick={save} disabled={pending} className="btn-primary rounded-full px-5">
          {pending ? "Saving…" : sequence ? "Save sequence" : "Create sequence"}
        </button>
        {saved && <span className="text-sm text-emerald-700">Saved</span>}
        {error && <span className="text-sm text-red-600">{error}</span>}
        {sequence && (
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              onClick={() => start(async () => { const r = await duplicateSequence(sequence.id); if (r.ok) router.push(`/templates/sequences?id=${r.id}`); else setError(r.error); })}
              className="rounded-full border border-slate-300 px-3 py-1 text-sm text-slate-600 hover:bg-slate-50"
            >
              Duplicate
            </button>
            <button
              type="button"
              onClick={() => {
                if (!confirm(`Delete "${sequence.name}"? Everyone in it stops getting its steps. Emails already sent stay on their records.`)) return;
                start(async () => { const r = await deleteSequence(sequence.id); if (r.ok) router.push("/templates/sequences"); else setError(r.error); });
              }}
              className="rounded-full border border-red-200 px-3 py-1 text-sm text-red-600 hover:bg-red-50"
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-brand-600" />
      {label}
    </label>
  );
}

function DelayRow({ step, first, settings, onChange }: { step: StepDraft; first: boolean; settings: SequenceSettings; onChange: (p: Partial<StepDraft>) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 py-2 pl-4 text-xs text-slate-500">
      <span className="h-6 border-l-2 border-dashed border-brand-200" aria-hidden />
      <span className="font-medium text-slate-600">⏱ {delayLabel(step.delayDays, step.delayHours, settings, first)}</span>
      <span className="flex items-center gap-1">
        <input type="number" min={0} max={365} value={step.delayDays} onChange={(e) => onChange({ delayDays: Math.max(0, Math.min(365, Number(e.target.value) || 0)) })} className="input w-16 px-2 py-0.5 text-xs" aria-label="Days" />
        {settings.days === "business" ? "business days" : "days"}
      </span>
      <span className="flex items-center gap-1">
        <input type="number" min={0} max={23} value={step.delayHours} onChange={(e) => onChange({ delayHours: Math.max(0, Math.min(23, Number(e.target.value) || 0)) })} className="input w-14 px-2 py-0.5 text-xs" aria-label="Hours" />
        hours
      </span>
    </div>
  );
}

function StepCard({
  index,
  count,
  step,
  stats,
  templates,
  onChange,
  onMove,
  onRemove,
}: {
  index: number;
  count: number;
  step: StepDraft;
  stats?: Stats[string];
  templates: TemplateOpt[];
  onChange: (p: Partial<StepDraft>) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
}) {
  const k = KIND[step.kind];
  const [editorKey, setEditorKey] = useState(0);
  const options = templates.filter((t) => t.kind === step.kind);
  const pickTemplate = (id: string) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return onChange({ templateId: null });
    onChange({ templateId: t.id, body: t.body, ...(step.kind === "email" ? { subject: t.subject } : {}) });
    setEditorKey((n) => n + 1);
  };
  const pct = (n: number) => (stats?.sent ? ` (${Math.round((n / stats.sent) * 100)}%)` : "");

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2">
        <span className={clsx("flex size-7 items-center justify-center rounded-full text-sm", k.tint)}>{k.icon}</span>
        <span className="text-sm font-semibold">
          Step {index + 1} · {k.label}
        </span>
        {step.approval && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">Needs approval</span>}
        <div className="ml-auto flex items-center gap-1 text-slate-500">
          <button type="button" disabled={index === 0} onClick={() => onMove(-1)} className="rounded px-1.5 hover:bg-slate-100 disabled:opacity-30" aria-label="Move up">↑</button>
          <button type="button" disabled={index === count - 1} onClick={() => onMove(1)} className="rounded px-1.5 hover:bg-slate-100 disabled:opacity-30" aria-label="Move down">↓</button>
          <button type="button" onClick={onRemove} className="rounded px-1.5 text-red-500 hover:bg-red-50" aria-label="Remove step">✕</button>
        </div>
      </div>
      <div className="space-y-3 p-4">
        {step.kind !== "task" && (
          <div className="max-w-sm">
            <select value={step.templateId ?? ""} onChange={(e) => pickTemplate(e.target.value)} className="input py-1 text-sm">
              <option value="">Start from a template…</option>
              {options.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
        )}
        {step.kind === "email" && (
          <>
            <input
              data-merge="1"
              value={step.subject ?? ""}
              onChange={(e) => onChange({ subject: e.target.value })}
              placeholder={index === 0 ? "Subject" : "Subject (leave blank to reply in the same thread)"}
              className="input"
            />
            <RichText key={editorKey} name={`step-${index}`} initialHtml={step.body} onChange={(html) => onChange({ body: html })} placeholder="Hi {first_name}, …" minHeight={140} className="email-html" />
            {index > 0 && (
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" checked={step.sameThread} onChange={(e) => onChange({ sameThread: e.target.checked })} className="size-4 accent-brand-600" />
                Send as a reply in the same email thread
              </label>
            )}
          </>
        )}
        {step.kind === "sms" && (
          <>
            <textarea data-merge="1" value={step.body} onChange={(e) => onChange({ body: e.target.value })} rows={3} placeholder={`Hi {first_name}, it's {my_first_name} from ${brand.name}…`} className="input" />
            <p className="text-xs text-slate-500">{step.body.length} characters. Sent from the sender&apos;s Quo number (Settings &gt; Texting).</p>
          </>
        )}
        {step.kind === "task" && (
          <>
            <input data-merge="1" value={step.subject ?? ""} onChange={(e) => onChange({ subject: e.target.value })} placeholder="Task title, e.g. Call {first_name}" className="input" />
            <div className="flex flex-wrap gap-2">
              <select value={step.taskType ?? "call"} onChange={(e) => onChange({ taskType: e.target.value })} className="input w-auto py-1 text-sm">
                <option value="call">Call</option>
                <option value="email">Email</option>
                <option value="todo">To-do</option>
              </select>
              <select value={step.taskPriority ?? "medium"} onChange={(e) => onChange({ taskPriority: e.target.value })} className="input w-auto py-1 text-sm">
                <option value="low">Low priority</option>
                <option value="medium">Medium priority</option>
                <option value="high">High priority</option>
              </select>
            </div>
            <textarea data-merge="1" value={step.body} onChange={(e) => onChange({ body: e.target.value })} rows={2} placeholder="Notes (optional)" className="input" />
            <p className="text-xs text-slate-500">The task is added for the sender, due the day this step runs. The sequence carries on to the next step by itself.</p>
          </>
        )}
        {step.kind !== "task" && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={step.approval} onChange={(e) => onChange({ approval: e.target.checked })} className="size-4 accent-brand-600" />
            Wait for my approval before sending (adds a task to approve it)
          </label>
        )}
        {stats && stats.sent + stats.failed > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <span><b>{stats.sent}</b> {step.kind === "task" ? "tasks added" : "sent"}</span>
            {step.kind === "email" && <span><b>{stats.opened}</b> opened{pct(stats.opened)}</span>}
            {step.kind === "email" && <span><b>{stats.clicked}</b> clicked{pct(stats.clicked)}</span>}
            <span><b>{stats.replied}</b> replied{pct(stats.replied)}</span>
            <span><b>{stats.booked}</b> booked</span>
            {stats.failed > 0 && <span className="text-red-600"><b>{stats.failed}</b> failed</span>}
          </div>
        )}
      </div>
    </div>
  );
}

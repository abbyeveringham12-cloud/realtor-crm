"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { deleteAutomation, saveAutomation, setAutomationActive } from "@/lib/automation-actions";
import { PRIORITIES, TASK_TYPES } from "@/lib/due";

export type AutomationRule = {
  id: string | null;
  name: string;
  active: boolean;
  /** "" = any stage */
  stageId: string;
  /** "" = all deals */
  dealId: string;
  action: "task" | "email" | "sms";
  /** "" = custom message */
  templateId: string;
  subject: string;
  body: string;
  taskType: string;
  priority: string;
  dueDays: number;
  dueTime: string;
  /** "" = don't add, "busy" = add to Google Calendar */
  calendar: string;
};

type Opt = { id: string; name: string };
type Props = { stages: { id: string; label: string }[]; deals: Opt[]; emailTemplates: Opt[]; smsTemplates: Opt[] };

const ACTIONS = [
  { key: "task", label: "Create a task" },
  { key: "email", label: "Send an email" },
  { key: "sms", label: "Send a text" },
] as const;

const time12 = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return `${((h! + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h! < 12 ? "AM" : "PM"}`;
};

/** One sentence that says what the automation does, for the collapsed card. */
function summary(r: AutomationRule, p: Props) {
  const stage = r.stageId ? p.stages.find((s) => s.id === r.stageId)?.label ?? "a stage" : "any stage";
  const who = r.dealId ? `"${p.deals.find((d) => d.id === r.dealId)?.name ?? "one deal"}"` : "any deal";
  const tpl = (list: Opt[]) => (r.templateId ? `"${list.find((t) => t.id === r.templateId)?.name ?? "template"}"` : "a custom message");
  const what =
    r.action === "task"
      ? `add the task "${r.subject || "…"}" due ${r.dueDays === 0 ? "the same day" : `${r.dueDays} day${r.dueDays === 1 ? "" : "s"} later`} at ${time12(r.dueTime)}${r.calendar ? ", on Google Calendar" : ""}`
      : r.action === "email"
        ? `email the contact ${tpl(p.emailTemplates)}`
        : `text the contact ${tpl(p.smsTemplates)}`;
  return `When ${who} moves into ${stage}, ${what}.`;
}

export function AutomationsEditor({ rules, ...p }: Props & { rules: AutomationRule[] }) {
  const [adding, setAdding] = useState(false);
  const blank: AutomationRule = {
    id: null,
    name: "",
    active: true,
    stageId: p.stages[0]?.id ?? "",
    dealId: "",
    action: "task",
    templateId: "",
    subject: "",
    body: "",
    taskType: "todo",
    priority: "medium",
    dueDays: 1,
    dueTime: "09:00",
    calendar: "",
  };
  return (
    <div className="space-y-3">
      {rules.length === 0 && !adding && <p className="text-sm text-slate-500">No automations yet.</p>}
      {rules.map((r) => (
        <RuleCard key={r.id} rule={r} {...p} />
      ))}
      {adding ? (
        <RuleCard rule={blank} {...p} startOpen onDone={() => setAdding(false)} />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="btn-primary rounded-full px-4">
          + New automation
        </button>
      )}
    </div>
  );
}

function RuleCard({ rule, startOpen, onDone, ...p }: Props & { rule: AutomationRule; startOpen?: boolean; onDone?: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(!!startOpen);
  const [v, setV] = useState(rule);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [dealQuery, setDealQuery] = useState("");
  const set = <K extends keyof AutomationRule>(k: K, val: AutomationRule[K]) => setV((x) => ({ ...x, [k]: val }));
  const dealOptions = useMemo(() => {
    const q = dealQuery.trim().toLowerCase();
    const list = q ? p.deals.filter((d) => d.name.toLowerCase().includes(q)) : p.deals;
    const picked = p.deals.find((d) => d.id === v.dealId);
    return picked && !list.includes(picked) ? [picked, ...list] : list;
  }, [dealQuery, p.deals, v.dealId]);
  const templates = v.action === "email" ? p.emailTemplates : p.smsTemplates;

  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveAutomation({
        id: v.id,
        name: v.name || null,
        active: v.active,
        stageId: v.stageId || null,
        dealId: v.dealId || null,
        action: v.action,
        templateId: v.action !== "task" && v.templateId ? v.templateId : null,
        subject: v.subject || null,
        body: v.body || null,
        taskType: v.taskType as "todo" | "call" | "email",
        priority: (v.priority || "medium") as "low" | "medium" | "high",
        dueDays: v.dueDays,
        dueTime: v.dueTime,
        calendar: v.action === "task" && v.calendar ? "busy" : null,
      });
      if (!r.ok) return setError(r.error);
      setOpen(false);
      onDone?.();
      router.refresh();
    });

  if (!open) {
    return (
      <div className={clsx("card flex items-start gap-3 p-3", !rule.active && "opacity-60")}>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            {rule.name || ACTIONS.find((a) => a.key === rule.action)?.label}
            {!rule.active && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">Off</span>}
          </p>
          <p className="text-sm text-slate-600">{summary(rule, p)}</p>
        </div>
        <label className="flex shrink-0 items-center gap-1.5 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={rule.active}
            disabled={pending}
            onChange={(e) => start(async () => { await setAutomationActive(rule.id!, e.target.checked); router.refresh(); })}
            className="size-4 accent-brand-600"
          />
          On
        </label>
        <button type="button" onClick={() => setOpen(true)} className="btn-secondary shrink-0 rounded-full px-3 py-1">Edit</button>
      </div>
    );
  }

  return (
    <div className="card space-y-3 p-4">
      <label className="block space-y-0.5">
        <span className="text-xs text-slate-500">Name (optional)</span>
        <input className="input" value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Welcome text when the agreement is signed" />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-0.5">
          <span className="text-xs text-slate-500">When a deal moves into</span>
          <select className="input" value={v.stageId} onChange={(e) => set("stageId", e.target.value)}>
            <option value="">Any stage</option>
            {p.stages.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </label>
        <div className="space-y-0.5">
          <span className="text-xs text-slate-500">For</span>
          <div className="flex gap-2">
            <select className="input w-36 shrink-0" value={v.dealId ? "one" : "all"} onChange={(e) => set("dealId", e.target.value === "one" ? (p.deals[0]?.id ?? "") : "")}>
              <option value="all">All deals</option>
              <option value="one">One deal</option>
            </select>
            {v.dealId && (
              <div className="min-w-0 flex-1 space-y-1">
                <input className="input" value={dealQuery} onChange={(e) => setDealQuery(e.target.value)} placeholder="Type to find a deal" />
                <select className="input" value={v.dealId} onChange={(e) => set("dealId", e.target.value)} size={Math.min(5, Math.max(2, dealOptions.length))}>
                  {dealOptions.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-0.5">
        <span className="text-xs text-slate-500">Do this</span>
        <div className="flex flex-wrap gap-2">
          {ACTIONS.map((a) => (
            <button
              key={a.key}
              type="button"
              onClick={() => setV((x) => ({ ...x, action: a.key, templateId: "" }))}
              className={clsx("rounded-full border px-3 py-1 text-sm font-medium", v.action === a.key ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-300 text-slate-600 hover:bg-slate-50")}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>

      {v.action === "task" ? (
        <>
          <label className="block space-y-0.5">
            <span className="text-xs text-slate-500">Task title</span>
            <input className="input" value={v.subject} onChange={(e) => set("subject", e.target.value)} placeholder="Call {first_name} about {deal_name}" />
          </label>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <label className="space-y-0.5">
              <span className="text-xs text-slate-500">Type</span>
              <select className="input" value={v.taskType} onChange={(e) => set("taskType", e.target.value)}>
                {TASK_TYPES.map((t) => (
                  <option key={t.key} value={t.key}>{t.label}</option>
                ))}
              </select>
            </label>
            <label className="space-y-0.5">
              <span className="text-xs text-slate-500">Priority</span>
              <select className="input" value={v.priority} onChange={(e) => set("priority", e.target.value)}>
                {PRIORITIES.filter((x) => x.key).map((x) => (
                  <option key={x.key} value={x.key}>{x.label}</option>
                ))}
              </select>
            </label>
            <label className="space-y-0.5">
              <span className="text-xs text-slate-500">Due (days after)</span>
              <input type="number" min={0} max={365} className="input" value={v.dueDays} onChange={(e) => set("dueDays", Math.max(0, Number(e.target.value) || 0))} />
            </label>
            <label className="space-y-0.5">
              <span className="text-xs text-slate-500">At</span>
              <input type="time" className="input" value={v.dueTime} onChange={(e) => set("dueTime", e.target.value || "09:00")} />
            </label>
            <label className="space-y-0.5">
              <span className="text-xs text-slate-500">Add to calendar</span>
              <select className="input" value={v.calendar} onChange={(e) => set("calendar", e.target.value)}>
                <option value="">Don&apos;t add</option>
                <option value="busy">Yes</option>
              </select>
            </label>
          </div>
          <label className="block space-y-0.5">
            <span className="text-xs text-slate-500">Notes (optional)</span>
            <textarea className="input" rows={2} value={v.body} onChange={(e) => set("body", e.target.value)} />
          </label>
          <p className="text-xs text-slate-500">The task goes to the deal owner. &ldquo;Add to calendar&rdquo; puts a 30-minute event on their Google Calendar at the due time.</p>
        </>
      ) : (
        <>
          <label className="block space-y-0.5">
            <span className="text-xs text-slate-500">{v.action === "email" ? "Email" : "Text"}</span>
            <select className="input" value={v.templateId} onChange={(e) => set("templateId", e.target.value)}>
              <option value="">Custom message</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>Template: {t.name}</option>
              ))}
            </select>
          </label>
          {!v.templateId && (
            <>
              {v.action === "email" && (
                <label className="block space-y-0.5">
                  <span className="text-xs text-slate-500">Subject</span>
                  <input className="input" value={v.subject} onChange={(e) => set("subject", e.target.value)} placeholder="Next steps for {deal_name}" />
                </label>
              )}
              <label className="block space-y-0.5">
                <span className="text-xs text-slate-500">Message</span>
                <textarea className="input" rows={v.action === "email" ? 6 : 3} value={v.body} onChange={(e) => set("body", e.target.value)} placeholder={`Hi {first_name|there}, …`} />
              </label>
              {v.action === "sms" && <p className="text-xs text-slate-500">{v.body.length} characters</p>}
            </>
          )}
          <p className="text-xs text-slate-500">
            Goes to the deal&apos;s contact from the deal owner&apos;s {v.action === "email" ? "Gmail (with their signature)" : "Quo number"}, and shows on the deal&apos;s timeline.
          </p>
        </>
      )}

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.active} onChange={(e) => set("active", e.target.checked)} className="size-4 accent-brand-600" /> On
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center gap-2">
        <button type="button" disabled={pending} onClick={save} className="btn-primary rounded-full px-4 py-1.5">
          {pending ? "Saving…" : v.id ? "Save" : "Add automation"}
        </button>
        <button
          type="button"
          onClick={() => {
            setV(rule);
            setError(null);
            setOpen(false);
            onDone?.();
          }}
          className="btn-secondary rounded-full px-4 py-1.5"
        >
          Cancel
        </button>
        {v.id && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (!confirm("Delete this automation?")) return;
              start(async () => {
                const r = await deleteAutomation(v.id!);
                if (!r.ok) return setError(r.error);
                router.refresh();
              });
            }}
            className="btn-danger ml-auto"
          >
            Delete
          </button>
        )}
      </div>
    </div>
  );
}

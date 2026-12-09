"use client";

import clsx from "clsx";
import { useState, useTransition } from "react";
import { type CallItemKey, createTasksFromCall, summarizeCallNow } from "@/lib/call-actions";
import type { CallInsights } from "@/lib/call-insights";
import type { TimelineItem } from "./timeline";

type Meta = Record<string, unknown>;

const insightsOf = (m: Meta): CallInsights | null => {
  const ai = m.ai as CallInsights | undefined;
  return ai && typeof ai.summary === "string" ? ai : null;
};
export const hasCallSummary = (m: Meta) => !!insightsOf(m);

const OWNER: Record<string, { label: string; cls: string }> = {
  us: { label: "You", cls: "bg-brand-100 text-brand-700" },
  them: { label: "Them", cls: "bg-pink-100 text-pink-700" },
  both: { label: "Both", cls: "bg-slate-100 text-slate-700" },
};

/** One line under a collapsed call: the start of the summary and how many follow-ups it has. */
export function CallSummaryPeek({ m }: { m: Meta }) {
  const ai = insightsOf(m)!;
  return (
    <div className="mt-1 space-y-1">
      <p className="line-clamp-2 text-sm text-slate-700">{ai.summary}</p>
      {(ai.promised.length > 0 || ai.nextSteps.length > 0) && (
        <p className="flex flex-wrap gap-2 text-xs font-semibold">
          {ai.promised.length > 0 && <span className="rounded-full bg-brand-pink/20 px-2 py-0.5 text-[#a3236b]">📤 {ai.promised.length} to send</span>}
          {ai.nextSteps.length > 0 && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-brand-700">→ {ai.nextSteps.length} next step{ai.nextSteps.length > 1 ? "s" : ""}</span>}
        </p>
      )}
    </div>
  );
}

/** Claude's summary of a Quo call: summary, "Promised to send" and "Next steps", each with a one-click task button. */
export function CallSummary({ item, dealId }: { item: TimelineItem; dealId: string | null }) {
  const m = item.metadata ?? {};
  const ai = insightsOf(m);
  const tasks = (m.aiTasks ?? {}) as Record<string, string>;
  const err = m.aiError as { message?: string; tries?: number } | undefined;
  const hasTranscript = typeof m.transcript === "string" && m.transcript.length > 200;
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const summarize = () => {
    setProblem(null);
    setBusy("summary");
    start(async () => {
      const r = await summarizeCallNow(item.id, dealId);
      if (!r.ok) setProblem(r.error ?? "Couldn't summarize this call");
      setBusy(null);
    });
  };
  const addTasks = (keys: CallItemKey[], tag: string) => {
    setProblem(null);
    setBusy(tag);
    start(async () => {
      const r = await createTasksFromCall(item.id, keys, dealId);
      if (!r.ok) setProblem(r.error ?? "Couldn't add the task");
      setBusy(null);
    });
  };

  if (!ai) {
    if (!hasTranscript) return null;
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-brand-200 bg-brand-50/50 px-3 py-2 text-sm">
        <span className="text-slate-700">
          {busy === "summary" ? "Claude is reading the call…" : (err?.tries ?? 0) >= 3 ? "Claude couldn't summarize this call." : "Claude will summarize this call shortly."}
        </span>
        <button type="button" disabled={pending} onClick={summarize} className="rounded-full bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
          {busy === "summary" ? "Summarizing…" : "Summarize now"}
        </button>
        {problem && <p className="w-full text-xs text-red-600">{problem}</p>}
      </div>
    );
  }

  const promisedKeys = ai.promised.map((_, i) => `p${i}` as CallItemKey);
  const stepKeys = ai.nextSteps.map((_, i) => `n${i}` as CallItemKey);
  const open = [...promisedKeys, ...stepKeys].filter((k) => !tasks[k]);

  return (
    <div className="overflow-hidden rounded-lg border border-brand-200 bg-white">
      <div className="flex items-center justify-between gap-2 bg-brand-50 px-3 py-2">
        <p className="text-xs font-bold uppercase tracking-wide text-brand-700">✨ Call summary</p>
        <button type="button" disabled={pending} onClick={summarize} className="text-xs text-slate-500 hover:text-brand-700 hover:underline disabled:opacity-60">
          {busy === "summary" ? "Redoing…" : "Redo"}
        </button>
      </div>
      <div className="space-y-3 px-3 py-3">
        <p className="text-sm leading-relaxed text-slate-800">{ai.summary}</p>

        {ai.promised.length > 0 && (
          <Section title="📤 Promised to send">
            {ai.promised.map((p, i) => (
              <Row key={`p${i}`} text={p} taskId={tasks[`p${i}`]} busy={busy === `p${i}`} disabled={pending} onTask={() => addTasks([`p${i}`], `p${i}`)} />
            ))}
          </Section>
        )}

        {ai.nextSteps.length > 0 && (
          <Section title="→ Next steps">
            {ai.nextSteps.map((s, i) => (
              <Row
                key={`n${i}`}
                text={s.text}
                chips={
                  <>
                    <span className={clsx("rounded-full px-2 py-0.5 text-[11px] font-semibold", OWNER[s.owner]?.cls)}>{OWNER[s.owner]?.label ?? s.owner}</span>
                    {s.when && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{s.when}</span>}
                  </>
                }
                taskId={tasks[`n${i}`]}
                busy={busy === `n${i}`}
                disabled={pending}
                onTask={() => addTasks([`n${i}`], `n${i}`)}
              />
            ))}
          </Section>
        )}

        {ai.promised.length === 0 && ai.nextSteps.length === 0 && <p className="text-xs text-slate-500">Nothing to send and no next steps on this call.</p>}

        {open.length > 1 && (
          <button type="button" disabled={pending} onClick={() => addTasks(open, "all")} className="rounded-full bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
            {busy === "all" ? "Adding…" : `Add all ${open.length} as tasks`}
          </button>
        )}
        {problem && <p className="text-xs text-red-600">{problem}</p>}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-600">{title}</p>
      <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">{children}</ul>
    </div>
  );
}

function Row({ text, chips, taskId, busy, disabled, onTask }: { text: string; chips?: React.ReactNode; taskId?: string; busy: boolean; disabled: boolean; onTask: () => void }) {
  return (
    <li className="flex items-start gap-2 px-2.5 py-2">
      <span className={clsx("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border-2", taskId ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300")}>
        {taskId && (
          <svg viewBox="0 0 20 20" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="3">
            <path d="M4 10l4 4 8-8" />
          </svg>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-slate-800">{text}</p>
        {chips && <div className="mt-1 flex flex-wrap gap-1.5">{chips}</div>}
      </div>
      {taskId ? (
        <span className="shrink-0 text-xs font-semibold text-brand-700">✓ Task added</span>
      ) : (
        <button type="button" disabled={disabled} onClick={onTask} className="shrink-0 rounded-full border border-brand-600 px-2.5 py-0.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60">
          {busy ? "Adding…" : "+ Task"}
        </button>
      )}
    </li>
  );
}

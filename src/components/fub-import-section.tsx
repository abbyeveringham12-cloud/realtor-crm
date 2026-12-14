"use client";

import { useRef, useState } from "react";
import { importFubDeals, importFubHistory, importFubPeople, type StepResult } from "@/lib/fub-import";
import { importGmailHistory } from "@/lib/gmail-history";

type Step = { key: string; label: string; run: (cursor: string) => Promise<StepResult> };
const STEPS: Step[] = [
  { key: "people", label: "People", run: importFubPeople },
  { key: "deals", label: "Deals", run: importFubDeals },
  { key: "history", label: "Notes, calls and texts", run: importFubHistory },
];
const GMAIL_STEPS: Step[] = [{ key: "gmail", label: "Emails from your Gmail", run: importGmailHistory }];
type Progress = { done: number; total: number | null; imported: number; finished: boolean; error?: string };

function useRunner(STEPS: Step[]) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const stop = useRef(false);

  async function start() {
    stop.current = false;
    setRunning(true);
    setProgress({});
    for (const step of STEPS) {
      let cursor = "";
      let count = 0;
      let imported = 0;
      let tries = 0;
      for (;;) {
        if (stop.current) break;
        let r: StepResult;
        try {
          r = await step.run(cursor);
        } catch (e) {
          r = { ok: false, error: e instanceof Error ? e.message : "Request failed" };
        }
        if (!r.ok) {
          if (++tries < 3) {
            await new Promise((ok) => setTimeout(ok, 3000));
            continue;
          }
          setProgress((p) => ({ ...p, [step.key]: { done: count, total: p[step.key]?.total ?? null, imported, finished: true, error: r.error } }));
          break;
        }
        tries = 0;
        imported += r.imported;
        count += r.count;
        cursor = r.cursor;
        const seen = count;
        setProgress((p) => ({ ...p, [step.key]: { done: seen, total: r.total, imported, finished: r.done } }));
        if (r.done) break;
      }
      if (stop.current) break;
    }
    setRunning(false);
  }

  return { running, progress, start, stop: () => (stop.current = true) };
}

function Buttons({ r, idle }: { r: ReturnType<typeof useRunner>; idle: string }) {
  return (
    <div className="flex gap-2">
      <button className="btn-primary rounded-full px-5" disabled={r.running} onClick={r.start}>
        {r.running ? "Importing…" : Object.keys(r.progress).length ? "Run again" : idle}
      </button>
      {r.running && (
        <button className="btn rounded-full px-4" onClick={r.stop}>
          Stop
        </button>
      )}
    </div>
  );
}

function ProgressList({ steps, progress }: { steps: Step[]; progress: Record<string, Progress> }) {
  if (!Object.keys(progress).length) return null;
  return (
    <ul className="space-y-2 text-sm">
      {steps.map((s) => {
        const p = progress[s.key];
        const pct = p?.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : p?.finished ? 100 : 0;
        return (
          <li key={s.key}>
            <div className="flex justify-between">
              <span className="font-medium">{s.label}</span>
              <span className="text-slate-500">
                {!p ? "Waiting" : p.error ? "Stopped" : p.finished ? `Done, ${p.imported} imported` : `${p.done}${p.total ? ` of ${p.total}` : ""}…`}
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-slate-100">
              <div className={`h-1.5 rounded-full ${p?.error ? "bg-red-500" : "bg-brand-500"}`} style={{ width: `${pct}%` }} />
            </div>
            {p?.error && <p className="mt-1 text-red-700">{p.error}</p>}
          </li>
        );
      })}
    </ul>
  );
}

export function FubImportSection({ ready }: { ready: boolean }) {
  const r = useRunner(STEPS);
  return (
    <section className="card space-y-3 p-5">
      <div>
        <h2 className="font-semibold">Import from Follow Up Boss</h2>
        <p className="text-sm text-slate-600">
          Copies your people, deals, notes, calls and texts from Follow Up Boss. Keep this page open until it finishes. It&apos;s safe to run again: records
          already imported are updated, not duplicated. Emails aren&apos;t in Follow Up Boss&apos;s API; import them from Gmail below.
        </p>
      </div>
      {!ready ? (
        <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">Add FUB_API_KEY in Netlify&apos;s environment variables, then redeploy.</p>
      ) : (
        <Buttons r={r} idle="Start import" />
      )}
      <ProgressList steps={STEPS} progress={r.progress} />
    </section>
  );
}

/** Email history isn't in Follow Up Boss's API, so it comes from the signed-in user's own Gmail. */
export function GmailHistorySection({ ready }: { ready: boolean }) {
  const r = useRunner(GMAIL_STEPS);
  return (
    <section className="card space-y-3 p-5">
      <div>
        <h2 className="font-semibold">Import email history from Gmail</h2>
        <p className="text-sm text-slate-600">
          Finds every email in your Gmail to or from each contact, of any age, and adds it to their timeline. Run it after the Follow Up Boss import, and
          keep this page open until it finishes. Safe to run again: emails already logged are skipped. New emails keep syncing automatically.
        </p>
      </div>
      {!ready ? (
        <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">
          First <a href="/api/gmail/connect?back=%2Fsettings%3Fs%3Dimport" className="font-medium underline">connect Gmail</a> and allow the CRM to read your
          email.
        </p>
      ) : (
        <Buttons r={r} idle="Import email history" />
      )}
      <ProgressList steps={GMAIL_STEPS} progress={r.progress} />
    </section>
  );
}

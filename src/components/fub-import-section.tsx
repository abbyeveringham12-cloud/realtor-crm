"use client";

import { useEffect, useRef, useState } from "react";
import { importFubDeals, importFubHistory, importFubPeople, type StepResult } from "@/lib/fub-import";

type Step = { key: string; label: string; run: (cursor: string) => Promise<StepResult> };
const STEPS: Step[] = [
  { key: "people", label: "People", run: importFubPeople },
  { key: "deals", label: "Deals", run: importFubDeals },
  { key: "history", label: "Notes, calls and texts", run: importFubHistory },
];
type Progress = { done: number; total: number | null; imported: number; finished: boolean; error?: string; cursor?: string };
type Saved = Record<string, Progress>;

/** Progress is saved in this browser after every batch, so a stopped or failed import picks up where it left off. */
const STORE = "fub-import-progress";
const load = (): Saved | null => {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "null") as Saved | null;
  } catch {
    return null;
  }
};
const save = (p: Saved | null) => {
  try {
    if (p) localStorage.setItem(STORE, JSON.stringify(p));
    else localStorage.removeItem(STORE);
  } catch {}
};
const MAX_TRIES = 6;

export function FubImportSection({ ready }: { ready: boolean }) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Saved>({});
  const stop = useRef(false);

  useEffect(() => {
    const saved = load();
    if (saved) setProgress(saved);
  }, []);

  const unfinished = Object.keys(progress).length > 0 && !STEPS.every((s) => progress[s.key]?.finished && !progress[s.key]?.error);

  async function start(resume: boolean) {
    stop.current = false;
    setRunning(true);
    let state: Saved = resume ? { ...(load() ?? progress) } : {};
    const update = (key: string, p: Progress) => {
      state = { ...state, [key]: p };
      save(state);
      setProgress(state);
    };
    if (!resume) save(null);
    setProgress(state);
    for (const step of STEPS) {
      const prev = state[step.key];
      if (prev?.finished && !prev.error) continue;
      let cursor = prev?.cursor ?? "";
      let count = prev?.done ?? 0;
      let imported = prev?.imported ?? 0;
      let total = prev?.total ?? null;
      let tries = 0;
      update(step.key, { done: count, total, imported, finished: false, cursor });
      for (;;) {
        if (stop.current) break;
        let r: StepResult;
        try {
          r = await step.run(cursor);
        } catch (e) {
          r = { ok: false, error: e instanceof Error ? e.message : "Request failed" };
        }
        if (!r.ok) {
          if (++tries < MAX_TRIES) {
            await new Promise((ok) => setTimeout(ok, 3000 * tries));
            continue;
          }
          update(step.key, { done: count, total, imported, finished: true, cursor, error: `${r.error} Press Resume to carry on from here.` });
          break;
        }
        tries = 0;
        imported += r.imported;
        count += r.count;
        cursor = r.cursor;
        total = r.total ?? total;
        update(step.key, { done: count, total, imported, finished: r.done, cursor });
        if (r.done) break;
      }
      if (stop.current || state[step.key]?.error) break;
    }
    setRunning(false);
  }

  return (
    <section className="card space-y-3 p-5">
      <div>
        <h2 className="font-semibold">Import from Follow Up Boss</h2>
        <p className="text-sm text-slate-600">
          Copies your people, deals, notes, calls and texts from Follow Up Boss. Keep this page open until it finishes; if it stops, press Resume to carry on
          where it left off. It&apos;s safe to run again: records already imported are updated, not duplicated. Emails aren&apos;t available from Follow Up
          Boss&apos;s API, so email history isn&apos;t copied.
        </p>
      </div>
      {!ready ? (
        <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">Add FUB_API_KEY in Netlify&apos;s environment variables, then redeploy.</p>
      ) : (
        <div className="flex gap-2">
          {running ? (
            <>
              <button className="btn-primary rounded-full px-5" disabled>
                Importing…
              </button>
              <button className="btn rounded-full px-4" onClick={() => (stop.current = true)}>
                Stop
              </button>
            </>
          ) : unfinished ? (
            <>
              <button className="btn-primary rounded-full px-5" onClick={() => start(true)}>
                Resume import
              </button>
              <button className="btn rounded-full px-4" onClick={() => start(false)}>
                Start over
              </button>
            </>
          ) : (
            <button className="btn-primary rounded-full px-5" onClick={() => start(false)}>
              {Object.keys(progress).length ? "Run again" : "Start import"}
            </button>
          )}
        </div>
      )}
      {Object.keys(progress).length > 0 && (
        <ul className="space-y-2 text-sm">
          {STEPS.map((s) => {
            const p = progress[s.key];
            const pct = p?.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : p?.finished ? 100 : 0;
            return (
              <li key={s.key}>
                <div className="flex justify-between">
                  <span className="font-medium">{s.label}</span>
                  <span className="text-slate-500">
                    {!p
                      ? "Waiting"
                      : p.error
                        ? `Stopped at ${p.done}${p.total ? ` of ${p.total}` : ""}`
                        : p.finished
                          ? `Done, ${p.imported} imported`
                          : `${p.done}${p.total ? ` of ${p.total}` : ""}${running ? "…" : " (paused)"}`}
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
      )}
    </section>
  );
}

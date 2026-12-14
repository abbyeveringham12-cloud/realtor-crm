"use client";

import { useRef, useState } from "react";
import { importGmailHistory } from "@/lib/gmail-history";

type Progress = { done: number; total: number | null; imported: number; finished: boolean; error?: string };

/** Admin > Import: email history isn't in Follow Up Boss's API, so it comes from the signed-in user's own Gmail. */
export function GmailHistorySection({ ready }: { ready: boolean }) {
  const [running, setRunning] = useState(false);
  const [p, setP] = useState<Progress | null>(null);
  const stop = useRef(false);

  async function start() {
    stop.current = false;
    setRunning(true);
    let cursor = "";
    let done = 0;
    let imported = 0;
    let tries = 0;
    setP({ done: 0, total: null, imported: 0, finished: false });
    while (!stop.current) {
      const r = await importGmailHistory(cursor).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : "Request failed" }));
      if (!r.ok) {
        if (++tries < 3) {
          await new Promise((ok) => setTimeout(ok, 3000));
          continue;
        }
        setP((x) => ({ done, total: x?.total ?? null, imported, finished: true, error: r.error }));
        break;
      }
      tries = 0;
      done += r.count;
      imported += r.imported;
      cursor = r.cursor;
      setP({ done, total: r.total, imported, finished: r.done });
      if (r.done) break;
    }
    setRunning(false);
  }

  const pct = p?.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : p?.finished ? 100 : 0;
  return (
    <section className="card space-y-3 p-5">
      <div>
        <h2 className="font-semibold">Import email history from Gmail</h2>
        <p className="text-sm text-slate-600">
          Emails aren&apos;t in Follow Up Boss&apos;s API, so this finds every email in your Gmail to or from each contact, of any age, and adds it to their
          timeline. Run it after the Follow Up Boss import and keep this page open until it finishes. Safe to run again: emails already logged are skipped.
          New emails keep syncing automatically.
        </p>
      </div>
      {!ready ? (
        <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">
          First <a href="/api/gmail/connect?back=%2Fsettings%3Fs%3Dimport" className="font-medium underline">connect Gmail</a> and allow the CRM to read your
          email.
        </p>
      ) : (
        <div className="flex gap-2">
          <button className="btn-primary rounded-full px-5" disabled={running} onClick={start}>
            {running ? "Importing…" : p ? "Run again" : "Import email history"}
          </button>
          {running && (
            <button className="btn rounded-full px-4" onClick={() => (stop.current = true)}>
              Stop
            </button>
          )}
        </div>
      )}
      {p && (
        <div className="text-sm">
          <div className="flex justify-between">
            <span className="font-medium">Contacts checked</span>
            <span className="text-slate-500">
              {p.error ? "Stopped" : p.finished ? `Done, ${p.imported} emails imported` : `${p.done}${p.total ? ` of ${p.total}` : ""}, ${p.imported} emails…`}
            </span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-slate-100">
            <div className={`h-1.5 rounded-full ${p.error ? "bg-red-500" : "bg-brand-500"}`} style={{ width: `${pct}%` }} />
          </div>
          {p.error && <p className="mt-1 text-red-700">{p.error}</p>}
        </div>
      )}
    </section>
  );
}

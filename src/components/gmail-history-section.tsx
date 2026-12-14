"use client";

import { useEffect, useRef, useState } from "react";
import { importGmailHistory } from "@/lib/gmail-history";

type Progress = { done: number; total: number | null; imported: number; finished: boolean; error?: string; waiting?: boolean };
type Saved = { cursor: string; done: number; imported: number; total: number | null };
const KEY = "gmail-import-progress";
const load = (): Saved | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
};
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Admin > Import: email history isn't in Follow Up Boss's API, so it comes from the signed-in user's own Gmail. */
export function GmailHistorySection({ ready }: { ready: boolean }) {
  const [running, setRunning] = useState(false);
  const [p, setP] = useState<Progress | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const stop = useRef(false);
  useEffect(() => setSaved(load()), []);

  async function start(resume: boolean) {
    stop.current = false;
    setRunning(true);
    const from = resume ? load() : null;
    let cursor = from?.cursor ?? "";
    let done = from?.done ?? 0;
    let imported = from?.imported ?? 0;
    let total = from?.total ?? null;
    let tries = 0;
    setP({ done, total, imported, finished: false });
    while (!stop.current) {
      const r = await importGmailHistory(cursor).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : "Request failed" }));
      if (!r.ok) {
        if (++tries < 3) {
          await sleep(3000);
          continue;
        }
        setP({ done, total, imported, finished: true, error: r.error });
        break;
      }
      tries = 0;
      done += r.count;
      imported += r.imported;
      cursor = r.cursor;
      total = r.total;
      if (r.done) {
        localStorage.removeItem(KEY);
        setSaved(null);
      } else {
        const s = { cursor, done, imported, total };
        localStorage.setItem(KEY, JSON.stringify(s));
        setSaved(s);
      }
      setP({ done, total, imported, finished: r.done, waiting: r.rateLimited });
      if (r.done) break;
      // Gmail's per-minute quota is used up: wait for it to refill, then carry on from here.
      if (r.rateLimited) for (let i = 0; i < 65 && !stop.current; i++) await sleep(1000);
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
          timeline. Run it after the Follow Up Boss import and keep this page open until it finishes (if it stops, press Resume). Safe to run again: emails already logged are skipped.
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
          {!running && saved ? (
            <>
              <button className="btn-primary rounded-full px-5" onClick={() => start(true)}>
                Resume
              </button>
              <button className="btn rounded-full px-4" onClick={() => start(false)}>
                Start over
              </button>
            </>
          ) : (
            <button className="btn-primary rounded-full px-5" disabled={running} onClick={() => start(false)}>
              {running ? "Importing…" : p ? "Run again" : "Import email history"}
            </button>
          )}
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
              {p.error ? "Stopped" : p.waiting && running ? `${p.done} of ${p.total}, Gmail limit reached, continuing in a minute…` : p.finished ? `Done, ${p.imported} emails imported` : `${p.done}${p.total ? ` of ${p.total}` : ""}, ${p.imported} emails…`}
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

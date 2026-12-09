"use client";

import { useState, useTransition } from "react";
import { cancelScheduledEmail, sendScheduledEmailNow } from "@/lib/email-tools";
import { Icon } from "./email-toolbar";

export type ScheduledRow = { id: string; sendAt: string; subject: string | null; toList: string | null; status: string; error: string | null };

const CLOCK = "M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z";
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Emails waiting to go out (Schedule send) on this contact or deal, with Send now / Cancel. */
export function ScheduledEmails({ rows }: { rows: ScheduledRow[] }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const list = rows.filter((r) => !hidden.includes(r.id));
  if (!list.length) return null;
  const act = (id: string, fn: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setBusy(id);
    setError(null);
    start(async () => {
      const r = await fn(id);
      setBusy(null);
      if (r.ok) setHidden((h) => [...h, id]);
      else setError(r.error);
    });
  };
  return (
    <div className="card mb-4 p-4">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-brand-700">
        <Icon d={CLOCK} className="size-4" /> Scheduled emails ({list.length})
      </h2>
      <ul className="divide-y divide-slate-100">
        {list.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{r.subject || "(no subject)"}</p>
              <p className="truncate text-xs text-slate-500">
                {r.status === "failed" ? <span className="text-red-600">Didn&apos;t send: {r.error}</span> : r.status === "sending" ? "Sending now…" : <>Sends {when(r.sendAt)}</>}
                {r.toList ? ` · to ${r.toList}` : ""}
              </p>
            </div>
            {r.status !== "sending" && (
              <div className="flex gap-2">
                <button type="button" disabled={busy === r.id} onClick={() => act(r.id, sendScheduledEmailNow)} className="rounded-full border border-brand-200 px-3 py-0.5 text-xs font-semibold text-brand-700 hover:bg-brand-50">
                  {busy === r.id ? "…" : r.status === "failed" ? "Try again" : "Send now"}
                </button>
                {r.status === "scheduled" && (
                  <button type="button" disabled={busy === r.id} onClick={() => confirm("Cancel this scheduled email? It won't be sent.") && act(r.id, cancelScheduledEmail)} className="rounded-full border border-slate-300 px-3 py-0.5 text-xs text-slate-600 hover:bg-slate-50">
                    Cancel
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

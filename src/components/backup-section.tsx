"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { backupNow } from "@/lib/backup-actions";

export type BackupRow = {
  id: string;
  trigger: string;
  status: string;
  fileName: string | null;
  driveLink: string | null;
  bytes: number | null;
  rowCount: number | null;
  error: string | null;
  startedAt: string;
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const size = (b: number | null) => (b == null ? "" : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

/** Admin > Backups: weekly copy of all CRM data in Google Drive, plus "Back up now". */
export function BackupSection({ ready, owner, folder, keep, rows }: { ready: boolean; owner: string | null; folder: string; keep: number; rows: BackupRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const lastOk = rows.find((r) => r.status === "done");

  return (
    <section className="card space-y-3 p-5">
      <div>
        <h2 className="font-semibold">Backups</h2>
        <p className="text-sm text-slate-600">
          Every Sunday night, all CRM data (every table, every row) is zipped and saved to Google Drive in the folder <b>{folder}</b>
          {owner ? <> of {owner}</> : null}. The newest {keep} backups are kept. Each zip has spreadsheets (CSV) and exact copies for restoring (JSON).
        </p>
      </div>
      {!ready && (
        <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">
          Backups need permission to save to Google Drive.{" "}
          <a href="/api/gmail/connect?back=%2Fsettings%3Fs%3Dbackup" className="font-medium underline">Reconnect Google</a> and allow Google Drive.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setMsg(null);
              const r = await backupNow().catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : "Request failed" }));
              setMsg(r.ok ? { ok: true, text: `Saved ${r.fileName} (${size(r.bytes)}, ${r.rowCount.toLocaleString()} rows).` } : { ok: false, text: r.error });
              router.refresh();
            })
          }
        >
          {pending ? "Backing up…" : "Back up now"}
        </button>
        <span className="text-sm text-slate-600">{lastOk ? `Last backup: ${when(lastOk.startedAt)}` : "No backup yet."}</span>
      </div>
      {msg && <p className={`rounded p-3 text-sm ${msg.ok ? "bg-brand-50 text-brand-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
      {rows.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span>
                {when(r.startedAt)} <span className="text-slate-500">· {r.trigger === "manual" ? "Back up now" : "Weekly"}</span>
              </span>
              {r.status === "done" ? (
                <span className="text-slate-600">
                  {size(r.bytes)}, {r.rowCount?.toLocaleString()} rows
                  {r.driveLink && (
                    <>
                      {" · "}
                      <a href={r.driveLink} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">Open in Drive</a>
                    </>
                  )}
                </span>
              ) : r.status === "running" ? (
                <span className="text-slate-500">Running…</span>
              ) : (
                <span className="w-full text-red-700">Failed: {r.error}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

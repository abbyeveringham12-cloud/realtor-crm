"use client";

import { useEffect, useState, useTransition } from "react";
import { deleteStage, saveStage, stageDealCount } from "@/lib/actions";
import { LTV_TIERS } from "@/lib/ltv";
import type { BoardStage } from "./board";

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** What else in the CRM looks this stage up by name, so renaming it is a conscious choice. */
function usedBy(label: string) {
  const out: string[] = [];
  const tier = LTV_TIERS.find((t) => t.stages.some((s) => norm(s) === norm(label)));
  if (tier) out.push(`the dashboard's ${tier.weight * 100}% lifetime value group`);
  if (norm(label) === "appointmentscheduled") out.push("the booking page, which moves booked deals here");
  return out;
}

/**
 * Side panel to edit, add or delete a pipeline stage, opened from a column's Edit button or "Add stage".
 * Same position and feel as the deal side panel.
 */
export function StagePanel({ stage, stages, pipeline, onClose, onSaved }: { stage: BoardStage | null; stages: BoardStage[]; pipeline?: string; onClose: () => void; onSaved: () => void }) {
  const isNew = !stage;
  const [label, setLabel] = useState(stage?.label ?? "");
  const [prob, setProb] = useState(String(Math.round((stage?.probability ?? 0.1) * 100)));
  const [kind, setKind] = useState<BoardStage["kind"]>(stage?.kind ?? "open");
  const [hidden, setHidden] = useState(stage?.hidden ?? false);
  const lastOpen = [...stages].reverse().find((s) => s.kind === "open");
  const [afterId, setAfterId] = useState(lastOpen?.id ?? stages.at(-1)?.id ?? "");
  const [count, setCount] = useState<number | null>(null);
  const [moveTo, setMoveTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();
  const others = stages.filter((s) => s.id !== stage?.id);
  const refs = stage ? usedBy(stage.label) : [];

  useEffect(() => {
    if (stage) stageDealCount(stage.id).then(setCount).catch(() => setCount(null));
  }, [stage]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = () =>
    start(async () => {
      setError(null);
      const p = Number(prob);
      if (!Number.isFinite(p) || p < 0 || p > 100) return setError("Probability is a number from 0 to 100.");
      const r = await saveStage({ id: stage?.id ?? null, label, probability: p, kind, hidden, pipeline, afterId: isNew ? afterId || null : undefined });
      if (!r.ok) return setError(r.error);
      onSaved();
    });

  const remove = () =>
    start(async () => {
      setError(null);
      const r = await deleteStage(stage!.id, moveTo || null);
      if (!r.ok) return setError(r.error);
      onSaved();
    });

  return (
    <aside
      role="dialog"
      aria-label={isNew ? "Add stage" : "Edit stage"}
      className="fixed bottom-0 right-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-30 md:top-12 flex pb-[env(safe-area-inset-bottom)] w-full flex-col border-l border-slate-300 bg-white shadow-2xl sm:w-[440px]"
    >
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-4">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{isNew ? "Add stage" : "Edit stage"}</span>
        <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label="Close">
          <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 5l10 10M15 5L5 15" /></svg>
        </button>
      </div>

      <form
        className="flex-1 space-y-4 overflow-y-auto p-5"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div>
          <label className="label" htmlFor="st-label">Stage name</label>
          <input id="st-label" className="input" value={label} onChange={(e) => setLabel(e.target.value)} autoFocus required maxLength={80} />
          {refs.length > 0 && label.trim() !== stage?.label && (
            <p className="mt-1 text-xs text-amber-700">This name is used by {refs.join(" and ")}. Renaming it takes the stage out of that.</p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="st-prob">Probability %</label>
            <input id="st-prob" type="number" min={0} max={100} className="input" value={prob} onChange={(e) => setProb(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="st-kind">Stage type</label>
            <select id="st-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as BoardStage["kind"])}>
              <option value="open">Open</option>
              <option value="won">Won (counts toward the growth goal)</option>
              <option value="lost">Closed / lost</option>
            </select>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} className="size-4 accent-brand-600" />
          Collapse this stage off the board (shown with &quot;Show closed stages&quot;)
        </label>
        {isNew && (
          <div>
            <label className="label" htmlFor="st-after">Put it after</label>
            <select id="st-after" className="input" value={afterId} onChange={(e) => setAfterId(e.target.value)}>
              {stages.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </div>
        )}
        {error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : isNew ? "Add stage" : "Save stage"}</button>

        {!isNew && (
          <div className="mt-6 space-y-3 border-t border-slate-200 pt-4">
            <p className="text-sm font-semibold">Delete this stage</p>
            {count === null ? (
              <p className="text-sm text-slate-400">Checking deals…</p>
            ) : count > 0 ? (
              <div>
                <label className="label" htmlFor="st-move">Move its {count} deal{count === 1 ? "" : "s"} to</label>
                <select id="st-move" className="input" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                  <option value="">Choose a stage…</option>
                  {others.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </div>
            ) : (
              <p className="text-sm text-slate-500">No deals are in this stage.</p>
            )}
            {confirmDelete ? (
              <div className="flex items-center gap-3">
                <button type="button" className="btn bg-red-600 text-white hover:bg-red-700" disabled={pending || (count ?? 0) > 0 && !moveTo} onClick={remove}>
                  Yes, delete &quot;{stage!.label}&quot;
                </button>
                <button type="button" className="text-sm text-slate-500 hover:underline" onClick={() => setConfirmDelete(false)}>Cancel</button>
              </div>
            ) : (
              <button type="button" className="btn-danger border border-red-200" disabled={count === null || (count > 0 && !moveTo)} onClick={() => setConfirmDelete(true)}>
                Delete stage
              </button>
            )}
          </div>
        )}
      </form>
    </aside>
  );
}

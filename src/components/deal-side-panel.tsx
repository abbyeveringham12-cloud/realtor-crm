"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Deal } from "@/db/schema";
import { updateDeal } from "@/lib/actions";
import { money } from "@/lib/format";
import { lifetimeValue } from "@/lib/ltv";
import { revenueRange } from "@/lib/property";
import { DealFields } from "./deal-form";
import type { RecordContext } from "./record-context";
import { Timeline, type TimelineItem } from "./timeline";

export type DealSidePanelData = {
  deal: Deal;
  stageLabel: string;
  stages: { id: string; label: string }[];
  users: { id: string; name: string }[];
  contacts: { id: string; label: string }[];
  items: TimelineItem[];
  ctx: RecordContext;
};

type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * Quick view of a deal that slides in from the right of the board: summary, the same action buttons as
 * the deal page, editable properties that save as you go, then recent activity.
 */
export function DealSidePanel({ data, loadingName, onClose }: { data: DealSidePanelData | null; loadingName?: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector('[role="dialog"][aria-label]:not([data-side-panel])')) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside
      role="dialog"
      aria-label="Deal preview"
      data-side-panel
      className="fixed bottom-0 right-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-30 md:top-12 flex pb-[env(safe-area-inset-bottom)] w-full flex-col border-l border-slate-300 bg-white shadow-2xl sm:w-[440px]"
    >
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-4">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Deal</span>
        <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label="Close">
          <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 5l10 10M15 5L5 15" /></svg>
        </button>
      </div>
      {data ? (
        <PanelBody key={data.deal.id} data={data} />
      ) : (
        <div className="p-5">
          <p className="text-lg font-semibold">{loadingName}</p>
          <p className="mt-2 text-sm text-slate-400">Loading…</p>
        </div>
      )}
    </aside>
  );
}

function PanelBody({ data }: { data: DealSidePanelData }) {
  const { deal } = data;
  const formRef = useRef<HTMLFormElement>(null);
  const lastSaved = useRef<string | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const queue = useRef(Promise.resolve());

  const snapshot = (form: HTMLFormElement) => JSON.stringify([...new FormData(form).entries()]);
  useEffect(() => {
    if (formRef.current) lastSaved.current = snapshot(formRef.current);
  }, []);

  const save = () => {
    const form = formRef.current;
    if (!form) return;
    const snap = snapshot(form);
    if (snap === lastSaved.current) return;
    const fd = new FormData(form);
    if (!String(fd.get("name") ?? "").trim()) {
      setState("error");
      setError("The deal needs a name.");
      return;
    }
    lastSaved.current = snap;
    setState("saving");
    setError(null);
    // One save at a time, in the order they were made.
    queue.current = queue.current.then(async () => {
      try {
        await updateDeal(deal.id, fd);
        setState("saved");
      } catch {
        lastSaved.current = null;
        setState("error");
        setError("Couldn't save that change. Please try again.");
      }
    });
  };

  const isInstant = (el: EventTarget) =>
    el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && (el.type === "date" || el.type === "checkbox"));

  const revenue = revenueRange(deal.revenueMin, deal.revenueMax);
  const ltv = lifetimeValue(deal.revenueMin, deal.revenueMax);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="space-y-5 p-5">
        <header className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M3 7h14v10H3z M7 7V4h6v3" /></svg>
          </span>
          <div className="min-w-0 flex-1">
            <Link href={`/deals/${deal.id}`} className="text-lg font-semibold leading-snug text-brand-700 hover:underline">
              {deal.name}
            </Link>
            <dl className="mt-1 space-y-0.5 text-sm text-slate-600">
              <div><dt className="inline text-slate-500">Projected revenue: </dt><dd className="inline">{revenue ?? "—"}</dd></div>
              <div><dt className="inline text-slate-500">Lifetime value: </dt><dd className="inline">{ltv !== null ? money(ltv) : "—"}</dd></div>
              <div><dt className="inline text-slate-500">Close date: </dt><dd className="inline">{deal.closeDate ? new Date(deal.closeDate).toLocaleDateString("en-US", { timeZone: "UTC" }) : "—"}</dd></div>
              <div><dt className="inline text-slate-500">Stage: </dt><dd className="inline">{data.stageLabel}</dd></div>
            </dl>
          </div>
        </header>

        <Timeline items={data.items} ctx={data.ctx} compact>
          <section className="border-t border-slate-200 pt-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">About this deal</h2>
              <span className="text-xs" aria-live="polite">
                {state === "saving" && <span className="text-slate-500">Saving…</span>}
                {state === "saved" && <span className="text-emerald-600">✓ Saved</span>}
                {state === "error" && <span className="text-red-600">{error}</span>}
              </span>
            </div>
            <form
              ref={formRef}
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
              onChange={(e) => {
                if (isInstant(e.target)) save();
              }}
              onBlur={save}
            >
              <DealFields deal={deal} stages={data.stages} users={data.users} contacts={data.contacts} />
              <p className="mt-3 text-xs text-slate-400">Changes save on their own as you pick or leave a field.</p>
            </form>
          </section>
          <Link href={`/deals/${deal.id}`} className="btn-secondary block w-full text-center">
            View record
          </Link>
        </Timeline>
      </div>
    </div>
  );
}

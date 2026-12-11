"use client";

import clsx from "clsx";
import { useState } from "react";

/** A HubSpot-style composer docked to the bottom right: collapse, expand and close. */
export function FloatingPanel({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [wide, setWide] = useState(false);
  return (
    <div
      role="dialog"
      aria-label={title}
      className={clsx(
        "fixed bottom-0 right-0 z-40 flex pb-[env(safe-area-inset-bottom)] flex-col overflow-hidden rounded-t-xl border border-slate-300 bg-white shadow-2xl sm:right-6",
        wide ? "w-full sm:w-[min(900px,calc(100vw-3rem))]" : "w-full sm:w-[560px]",
        collapsed ? "h-[calc(3rem+env(safe-area-inset-bottom))]" : wide ? "h-[min(88vh,900px)]" : "max-h-[85vh]",
      )}
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-200 bg-slate-50 px-3">
        <button type="button" onClick={() => setCollapsed((c) => !c)} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label={collapsed ? "Expand" : "Collapse"}>
          <svg viewBox="0 0 20 20" className={clsx("size-4 transition-transform", collapsed && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 8l5 5 5-5" /></svg>
        </button>
        <h2 className="flex-1 font-semibold">{title}</h2>
        <button type="button" onClick={() => { setWide((w) => !w); setCollapsed(false); }} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label={wide ? "Shrink" : "Enlarge"}>
          <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            {wide ? <path d="M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5" /> : <path d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5" />}
          </svg>
        </button>
        <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label="Close">
          <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 5l10 10M15 5L5 15" /></svg>
        </button>
      </div>
      <div className={clsx("min-h-0 flex-1 overflow-y-auto", collapsed && "hidden")}>{children}</div>
      {footer && <div className={clsx("shrink-0 border-t border-slate-200 bg-white px-4 py-3", collapsed && "hidden")}>{footer}</div>}
    </div>
  );
}

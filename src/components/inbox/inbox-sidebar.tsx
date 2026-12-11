"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { EmailComposer } from "../email-composer";
import type { RecordContext } from "../record-context";

export type FolderItem = { key: string; label: string; count: number };

/** Gmail's left column icons (24px Material-style outlines). */
export const FOLDER_ICONS: Record<string, string> = {
  inbox: "M4 4h16v16H4zM4 14h4l1.5 2h5L16 14h4",
  starred: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z",
  important: "M4 6h11l5 6-5 6H4l4-6z",
  sent: "M3 20l18-8L3 4l2 8-2 8zM5 12h8",
  drafts: "M5 4h10l4 4v12H5zM14 4v5h5M8 14h8M8 17h5",
  all: "M4 6h16v13H4zM4 6l8 6 8-6M7 3h10",
  spam: "M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3zM12 7v6M12 16v.5",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
};

export function FolderIcon({ k, className }: { k: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={clsx("size-5 shrink-0", className)} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      <path d={FOLDER_ICONS[k] ?? FOLDER_ICONS.inbox} />
    </svg>
  );
}

const PENCIL = "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4";

/** Left column: Compose and the folders. On phones, a floating Compose button instead (folders are in the top bar). */
export function InboxSidebar({ folders, ctx }: { folders: FolderItem[]; ctx: RecordContext }) {
  const [composing, setComposing] = useState(false);
  const path = usePathname();
  const params = useSearchParams();
  const active = path === "/inbox" || path.startsWith("/inbox/") ? params.get("f") ?? "inbox" : "";
  return (
    <>
      <aside className="hidden w-60 shrink-0 flex-col py-3 pr-3 md:flex">
        <button
          type="button"
          onClick={() => setComposing(true)}
          className="mb-4 ml-2 flex w-fit items-center gap-3 rounded-2xl bg-brand-sky/60 px-5 py-4 text-sm font-semibold text-brand-navy shadow-sm transition hover:bg-brand-sky hover:shadow"
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d={PENCIL} /></svg>
          Compose
        </button>
        <nav className="space-y-0.5">
          {folders.map((f) => {
            const on = active === f.key;
            return (
              <Link
                key={f.key}
                href={f.key === "inbox" ? "/inbox" : `/inbox?f=${f.key}`}
                className={clsx(
                  "flex h-8 items-center gap-4 rounded-r-full pl-6 pr-4 text-sm",
                  on ? "bg-brand-sky/50 font-bold text-brand-navy" : "text-slate-700 hover:bg-slate-200/70",
                  f.count > 0 && f.key !== "drafts" && "font-bold",
                )}
              >
                <FolderIcon k={f.key} />
                <span className="flex-1">{f.label}</span>
                {f.count > 0 && <span className="text-xs">{f.count.toLocaleString()}</span>}
              </Link>
            );
          })}
        </nav>
      </aside>
      {path === "/inbox" && !composing && <button
        type="button"
        onClick={() => setComposing(true)}
        className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] right-4 z-20 flex items-center gap-2 rounded-2xl bg-brand-sky px-5 py-4 text-sm font-semibold text-brand-navy shadow-lg md:hidden"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d={PENCIL} /></svg>
        Compose
      </button>}
      {composing && <EmailComposer ctx={ctx} autoContact onClose={() => setComposing(false)} />}
    </>
  );
}

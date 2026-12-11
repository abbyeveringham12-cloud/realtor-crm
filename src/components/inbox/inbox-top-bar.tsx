"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useOutsideClose } from "../menu";
import { FolderIcon, type FolderItem } from "./inbox-sidebar";

/** Search mail (Gmail's search words work), plus a folder picker on phones. */
export function InboxTopBar({ folders }: { folders: FolderItem[] }) {
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const folder = params.get("f") ?? "inbox";
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  const current = folders.find((f) => f.key === folder) ?? folders[0]!;
  return (
    <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2 md:border-0 md:px-4 md:pt-3">
      <div ref={ref} className="relative md:hidden">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-2 text-sm font-semibold" aria-expanded={open}>
          <FolderIcon k={current.key} className="size-4" />
          {current.label}
          {current.count > 0 && current.key !== "drafts" && <span className="text-xs text-brand-700">{current.count}</span>}
          <svg viewBox="0 0 10 6" className="size-2 fill-current" aria-hidden><path d="M0 0h10L5 6z" /></svg>
        </button>
        {open && (
          <div className="absolute left-0 top-full z-40 mt-1 w-56 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
            {folders.map((f) => (
              <Link key={f.key} href={f.key === "inbox" ? "/inbox" : `/inbox?f=${f.key}`} onClick={() => setOpen(false)} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-slate-100">
                <FolderIcon k={f.key} className="size-4" />
                <span className="flex-1">{f.label}</span>
                {f.count > 0 && <span className="text-xs font-semibold">{f.count}</span>}
              </Link>
            ))}
          </div>
        )}
      </div>
      <form action="/inbox" className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-[#eaf1fb] px-4 py-2 focus-within:bg-white focus-within:shadow md:max-w-2xl md:py-2.5">
        <svg viewBox="0 0 24 24" className="size-5 shrink-0 text-slate-600" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg>
        {folder !== "inbox" && <input type="hidden" name="f" value={folder} />}
        <input key={q} name="q" defaultValue={q} placeholder="Search mail" className="min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm" />
        {q && (
          <Link href={folder === "inbox" ? "/inbox" : `/inbox?f=${folder}`} className="text-slate-500 hover:text-slate-900" aria-label="Clear search">
            ✕
          </Link>
        )}
      </form>
    </div>
  );
}

"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { quickSearch, type QuickResult } from "@/lib/deal-contact-actions";
import { useOutsideClose } from "./menu";

/**
 * Header search: as you type, a bubble drops down with matching contacts and deals. Click one (or use
 * the arrow keys and Enter) to open it. Enter with nothing picked opens the full results page.
 */
export function GlobalSearch({ variant }: { variant: "desktop" | "phone" }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<{ contacts: QuickResult[]; deals: QuickResult[] } | null>(null);
  const [active, setActive] = useState(-1);
  const seq = useRef(0);
  const ref = useOutsideClose(open, () => setOpen(false));

  useEffect(() => {
    const term = q.trim();
    if (!term) {
      setRes(null);
      return;
    }
    const n = ++seq.current;
    const t = setTimeout(() => {
      quickSearch(term)
        .then((r) => {
          if (n === seq.current) {
            setRes(r);
            setActive(-1);
          }
        })
        .catch(() => {});
    }, 120);
    return () => clearTimeout(t);
  }, [q]);

  const items = res ? [...res.contacts, ...res.deals] : [];
  const go = (href: string) => {
    setOpen(false);
    setQ("");
    setRes(null);
    router.push(href);
  };
  const hrefOf = (r: QuickResult) => (r.kind === "contact" ? `/contacts/${r.id}` : `/deals/${r.id}`);
  const allHref = `/search?q=${encodeURIComponent(q.trim())}`;
  const phone = variant === "phone";

  const row = (r: QuickResult, i: number) => (
    <li key={`${r.kind}-${r.id}`}>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onMouseEnter={() => setActive(i)}
        onClick={() => go(hrefOf(r))}
        className={clsx("flex w-full items-center gap-3 px-3 text-left text-slate-800", phone ? "py-3" : "py-2", i === active ? "bg-brand-50" : "hover:bg-slate-50")}
      >
        <span className={clsx("flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold", r.kind === "contact" ? "bg-brand-sky/60 text-brand-navy" : "bg-brand-50 text-brand-700")}>
          {r.kind === "contact" ? (
            r.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()
          ) : (
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden><path d="M3 7h14v10H3z M7 7V4h6v3" /></svg>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{r.name}</span>
          {r.detail && <span className="block truncate text-xs text-slate-500">{r.detail}</span>}
        </span>
      </button>
    </li>
  );

  return (
    <div ref={ref} className={clsx("relative", phone ? "w-full" : "w-full")}>
      <form
        action="/search"
        onSubmit={(e) => {
          e.preventDefault();
          if (active >= 0 && items[active]) go(hrefOf(items[active]!));
          else if (q.trim()) go(allHref);
        }}
        className="relative"
      >
        {!phone && (
          <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-500" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
        )}
        <input
          name="q"
          type="search"
          autoComplete="off"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(a + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, -1));
            }
          }}
          placeholder={phone ? "Search people and deals" : "Search"}
          aria-label="Search contacts and deals"
          className={
            phone
              ? "w-full rounded-full border border-white/30 bg-nav px-4 py-2 text-base text-white placeholder:text-brand-sky/70 outline-none focus:border-brand-sky"
              : "w-full rounded-full border-0 bg-white py-1.5 pl-8 pr-3 text-sm font-normal text-slate-900 placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-brand-pink"
          }
        />
      </form>
      {open && q.trim() && (
        <div className={clsx("absolute z-50 mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl", phone ? "inset-x-0" : "right-0 w-96 max-w-[90vw]")}>
          {/* Little arrow so it reads as a bubble coming off the box. */}
          <span className="absolute -top-1.5 left-6 size-3 rotate-45 border-l border-t border-slate-200 bg-white" aria-hidden />
          <div className="relative max-h-[70vh] overflow-y-auto py-1">
            {res === null ? (
              <p className="px-3 py-3 text-sm text-slate-400">Searching…</p>
            ) : items.length === 0 ? (
              <p className="px-3 py-3 text-sm text-slate-500">No contacts or deals match &ldquo;{q.trim()}&rdquo;.</p>
            ) : (
              <>
                {res.contacts.length > 0 && (
                  <>
                    <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Contacts</p>
                    <ul>{res.contacts.map((r, i) => row(r, i))}</ul>
                  </>
                )}
                {res.deals.length > 0 && (
                  <>
                    <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Deals</p>
                    <ul>{res.deals.map((r, i) => row(r, i + res.contacts.length))}</ul>
                  </>
                )}
              </>
            )}
          </div>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => go(allHref)}
            className="relative block w-full border-t border-slate-100 px-3 py-2.5 text-left text-sm font-medium text-brand-700 hover:bg-slate-50"
          >
            See all results for &ldquo;{q.trim()}&rdquo; (incl. notes, texts and emails)
          </button>
        </div>
      )}
    </div>
  );
}

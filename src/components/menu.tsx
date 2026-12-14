"use client";

import clsx from "clsx";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { setContactField } from "@/lib/actions";

export function useOutsideClose(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

/** Close a floating (position: fixed) menu when the page scrolls or resizes, but not when the menu's own list scrolls. */
export function useCloseOnPageScroll(open: boolean, close: () => void, menu: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      if (menu.current && e.target instanceof Node && menu.current.contains(e.target)) return;
      close();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, close, menu]);
}

export function SearchBox({ value, onChange, onEnter }: { value: string; onChange: (v: string) => void; onEnter?: () => void }) {
  return (
    <div className="p-2">
      <input
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        placeholder="Search"
        className="w-full rounded-full border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-brand-500"
      />
    </div>
  );
}

/** A HubSpot-style filter dropdown: "Lead status ▾" opening a searchable list of links. */
export function FilterMenu({
  label,
  options,
  align = "left",
}: {
  label: string;
  options: { label: string; href: string; active?: boolean }[];
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useOutsideClose(open, () => setOpen(false));
  const active = options.find((o) => o.active && o.label !== "Any");
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={clsx(
          "flex items-center gap-1 rounded px-2 py-1 text-sm font-semibold hover:bg-slate-100",
          active ? "text-brand-700" : "text-slate-800",
        )}
      >
        {active ? `${label}: ${active.label}` : label}
        <Caret />
      </button>
      {open && (
        <div className={clsx("absolute z-30 mt-1 w-60 rounded-xl border border-slate-200 bg-white py-1 shadow-lg", align === "right" ? "right-0" : "left-0")}>
          {options.length > 6 && <SearchBox value={q} onChange={setQ} />}
          <ul className="max-h-72 overflow-y-auto">
            {shown.map((o) => (
              <li key={o.href}>
                <Link
                  href={o.href}
                  onClick={() => setOpen(false)}
                  className={clsx("block px-4 py-2 text-sm hover:bg-slate-100", o.active && "bg-slate-50 font-medium text-brand-700")}
                >
                  {o.label}
                </Link>
              </li>
            ))}
            {shown.length === 0 && <li className="px-4 py-2 text-sm text-slate-400">No matches</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Dark pill button with a menu, like HubSpot's "Add contacts ▾". */
export function ActionMenu({ label, items }: { label: string; items: { label: string; href: string }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 rounded-full bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-[#0a5250]">
        {label}
        <Caret />
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-56 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {items.map((i) => (
            <Link key={i.href} href={i.href} onClick={() => setOpen(false)} className="block px-4 py-2 text-sm hover:bg-slate-100">
              {i.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** Click a table cell to change Lead status / Lead source in place. */
export function InlineSelect({
  contactId,
  field,
  value,
  options,
}: {
  contactId: string;
  field: "leadStatus" | "leadSource";
  value: string | null;
  options: { value: string; label: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [current, setCurrent] = useState(value);
  const [pending, start] = useTransition();
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useOutsideClose(open, () => setOpen(false));
  // The menu floats above the table so the table's scroll area doesn't clip it; close it when the page scrolls.
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setOpen(false), []);
  useCloseOnPageScroll(open, closeMenu, menuRef);
  const label = options.find((o) => o.value === current)?.label ?? current;
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()));
  const pick = (v: string | null) => {
    setOpen(false);
    setQ("");
    setCurrent(v);
    start(() => setContactField(contactId, field, v));
  };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const top = r.bottom + 300 > window.innerHeight ? Math.max(8, r.top - 300) : r.bottom + 4;
          setPos({ top, left: Math.min(r.left, window.innerWidth - 232) });
          setOpen((o) => !o);
        }}
        className={clsx(
          "flex w-full items-center justify-between gap-2 rounded px-1 py-0.5 text-left hover:bg-slate-100",
          open && "ring-2 ring-[#06403f]",
          pending && "opacity-50",
        )}
      >
        <span className="truncate">{label || "--"}</span>
        <span className="text-slate-400 opacity-0 group-hover:opacity-100"><Caret /></span>
      </button>
      {open && pos && (
        <div ref={menuRef} style={{ top: pos.top, left: pos.left }} className="fixed z-40 w-56 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          <SearchBox value={q} onChange={setQ} onEnter={() => shown[0] && pick(shown[0].value)} />
          <ul className="max-h-64 overflow-y-auto overscroll-contain">
            {shown.map((o) => (
              <li key={o.value}>
                <button type="button" onClick={() => pick(o.value)} className={clsx("block w-full px-4 py-2 text-left text-sm hover:bg-slate-100", o.value === current && "bg-slate-50 font-medium")}>
                  {o.label}
                </button>
              </li>
            ))}
            {current && (
              <li className="border-t border-slate-100">
                <button type="button" onClick={() => pick(null)} className="block w-full px-4 py-2 text-left text-sm text-slate-500 hover:bg-slate-100">
                  Clear
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Caret() {
  return (
    <svg viewBox="0 0 10 6" className="size-2.5 fill-current" aria-hidden>
      <path d="M0 0h10L5 6z" />
    </svg>
  );
}

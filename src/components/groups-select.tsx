"use client";

import clsx from "clsx";
import { useEffect, useState, useTransition } from "react";
import { setContactGroups } from "@/lib/actions";
import { CONTACT_GROUPS, type GroupOption } from "@/lib/groups";
import { Caret, useOutsideClose } from "./menu";

/** Pick a contact's groups. Each tick saves right away. */
export function GroupsSelect({
  contactId,
  value,
  align = "left",
  options = CONTACT_GROUPS,
}: {
  contactId: string;
  value: string[];
  align?: "left" | "right";
  /** The editable group list (see lib/contact-options). */
  options?: GroupOption[];
}) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(value);
  const [pending, start] = useTransition();
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useOutsideClose(open, () => setOpen(false));
  useEffect(() => setCurrent(value), [value]);

  // The menu floats above tables so their scroll area doesn't clip it; close it on scroll.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const toggle = (g: string) => {
    const next = current.includes(g) ? current.filter((x) => x !== g) : [...current, g];
    setCurrent(next);
    start(() => setContactGroups(contactId, next));
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const top = r.bottom + 220 > window.innerHeight ? Math.max(8, r.top - 220) : r.bottom + 4;
          const left = align === "right" ? Math.max(8, r.right - 224) : Math.min(r.left, window.innerWidth - 232);
          setPos({ top, left });
          setOpen((o) => !o);
        }}
        className={clsx(
          "flex w-full items-center justify-between gap-2 rounded px-1 py-0.5 text-left hover:bg-slate-100",
          open && "ring-2 ring-[#06403f]",
          pending && "opacity-60",
        )}
        aria-label="Groups"
      >
        <span className={clsx("flex flex-wrap gap-1", align === "right" && "justify-end")}>
          {options.some((g) => current.includes(g.value)) ? (
            options.filter((g) => current.includes(g.value)).map((g) => (
              <span key={g.value} className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                {g.label}
              </span>
            ))
          ) : (
            <span className="text-slate-400">--</span>
          )}
        </span>
        <span className="text-slate-400 opacity-0 group-hover:opacity-100"><Caret /></span>
      </button>
      {open && pos && (
        <div style={{ top: pos.top, left: pos.left }} className="fixed z-40 w-56 rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-lg">
          {options.length === 0 && <p className="px-4 py-2 text-slate-400">No groups yet.</p>}
          {options.map((g) => (
            <label key={g.value} className="flex cursor-pointer items-center gap-2 px-4 py-2 hover:bg-slate-100">
              <input type="checkbox" checked={current.includes(g.value)} onChange={() => toggle(g.value)} className="size-4 accent-[#06403f]" />
              {g.label}
            </label>
          ))}
          <p className="border-t border-slate-100 px-4 pt-2 pb-1 text-xs text-slate-400">{pending ? "Saving…" : "Saves automatically"}</p>
        </div>
      )}
    </div>
  );
}

"use client";

import clsx from "clsx";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setContactGroups } from "@/lib/actions";
import { addContactOption } from "@/lib/record-actions";
import { CONTACT_GROUPS, type GroupOption } from "@/lib/groups";
import { Caret, SearchBox, useCloseOnPageScroll, useOutsideClose } from "./menu";

/** Pick a contact's tags (stored as "groups"). Each tick saves right away; typing a new name offers to create the tag. */
export function GroupsSelect({
  contactId,
  value,
  align = "left",
  options: baseOptions = CONTACT_GROUPS,
  showPlus = false,
}: {
  contactId: string;
  value: string[];
  align?: "left" | "right";
  /** The editable group list (see lib/contact-options). */
  options?: GroupOption[];
  /** Show a round "+" after the tags (contact page). */
  showPlus?: boolean;
}) {
  const router = useRouter();
  const [added, setAdded] = useState<GroupOption[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const options = [...baseOptions, ...added.filter((a) => !baseOptions.some((o) => o.value === a.value))];
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(value);
  const [pending, start] = useTransition();
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useOutsideClose(open, () => setOpen(false));
  useEffect(() => setCurrent(value), [value]);

  const [q, setQ] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setOpen(false), []);
  // The menu floats above tables so their scroll area doesn't clip it; close it when the page (not the list) scrolls.
  useCloseOnPageScroll(open, closeMenu, menuRef);
  const shown = options.filter((g) => g.label.toLowerCase().includes(q.toLowerCase()));
  const typed = q.trim();
  const canCreate = typed !== "" && !options.some((g) => g.label.toLowerCase() === typed.toLowerCase());

  const create = () => {
    if (!canCreate) return;
    setCreateError(null);
    start(async () => {
      const r = await addContactOption("group", typed);
      if (!r.ok || !r.value) return setCreateError(r.ok ? "Couldn't add that tag." : r.error);
      const opt = { value: r.value, label: typed };
      setAdded((a) => [...a, opt]);
      setQ("");
      const next = [...current, opt.value];
      setCurrent(next);
      await setContactGroups(contactId, next);
      router.refresh();
    });
  };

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
          const top = r.bottom + 340 > window.innerHeight ? Math.max(8, r.top - 340) : r.bottom + 4;
          const left = align === "right" ? Math.max(8, r.right - 224) : Math.min(r.left, window.innerWidth - 232);
          setPos({ top, left });
          setQ("");
          setCreateError(null);
          setOpen((o) => !o);
        }}
        className={clsx(
          "flex w-full items-center justify-between gap-2 rounded px-1 py-0.5 text-left hover:bg-slate-100",
          open && "ring-2 ring-[#06403f]",
          pending && "opacity-60",
        )}
        aria-label="Tags"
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
        {showPlus ? (
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white" aria-hidden>
            <svg viewBox="0 0 20 20" className="size-3" fill="currentColor"><path d="M10 4a1 1 0 011 1v4h4a1 1 0 110 2h-4v4a1 1 0 11-2 0v-4H5a1 1 0 110-2h4V5a1 1 0 011-1z" /></svg>
          </span>
        ) : (
          <span className="text-slate-400 opacity-0 group-hover:opacity-100"><Caret /></span>
        )}
      </button>
      {open && pos && (
        <div ref={menuRef} style={{ top: pos.top, left: pos.left }} className="fixed z-40 w-56 rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-lg">
          <SearchBox value={q} onChange={setQ} onEnter={() => (canCreate && shown.length === 0 ? create() : shown[0] && toggle(shown[0].value))} />
          <div className="max-h-64 overflow-y-auto overscroll-contain">
            {canCreate && (
              <button type="button" onClick={create} disabled={pending} className="flex w-full items-center gap-2 px-4 py-2 text-left font-medium text-brand-700 hover:bg-slate-100 disabled:opacity-60">
                <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs leading-none text-white">+</span>
                <span className="truncate">Create new tag &ldquo;{typed}&rdquo;</span>
              </button>
            )}
            {createError && <p className="px-4 py-1 text-xs text-red-600">{createError}</p>}
            {options.length === 0 && !typed && <p className="px-4 py-2 text-slate-400">No tags yet. Type to create one.</p>}
            {typed && shown.length === 0 && <p className="px-4 py-2 text-slate-400">No tags match &ldquo;{typed}&rdquo;</p>}
            {shown.map((g) => (
              <label key={g.value} className="flex cursor-pointer items-center gap-2 px-4 py-2 hover:bg-slate-100">
                <input type="checkbox" checked={current.includes(g.value)} onChange={() => toggle(g.value)} className="size-4 accent-[#06403f]" />
                {g.label}
              </label>
            ))}
          </div>
          <p className="border-t border-slate-100 px-4 pt-2 pb-1 text-xs text-slate-400">{pending ? "Saving…" : "Saves automatically"}</p>
        </div>
      )}
    </div>
  );
}

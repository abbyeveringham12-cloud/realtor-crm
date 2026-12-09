"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { type InlineTextField, setContactText } from "@/lib/actions";

/**
 * A Contacts table cell you can click to edit in place. Enter or clicking away saves, Esc cancels.
 * Email and phone keep a small icon to email or call.
 */
export function InlineText({
  contactId,
  field,
  value,
  link,
  bold,
}: {
  contactId: string;
  field: InlineTextField;
  value: string | null;
  link?: "mailto" | "tel";
  bold?: boolean;
}) {
  const [current, setCurrent] = useState(value);
  const [draft, setDraft] = useState(value ?? "");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setCurrent(value), [value]);
  useEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 1500);
    return () => clearTimeout(t);
  }, [saved]);

  const open = () => {
    setDraft(current ?? "");
    setError(null);
    setEditing(true);
  };
  const save = () => {
    if (draft.trim() === (current ?? "")) return setEditing(false);
    start(async () => {
      const r = await setContactText(contactId, field, draft);
      if (!r.ok) return setError(r.error);
      setCurrent(r.value);
      setEditing(false);
      setError(null);
      setSaved(true);
    });
  };

  if (editing) {
    return (
      <div className="min-w-[160px]">
        <input
          ref={ref}
          type={field === "email" ? "email" : field === "phone" ? "tel" : "text"}
          value={draft}
          disabled={pending}
          aria-label={`Edit ${field}`}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            } else if (e.key === "Escape") {
              setEditing(false);
              setError(null);
            }
          }}
          className={`w-full rounded border bg-white px-1.5 py-0.5 text-sm outline-none ring-brand-200 focus:ring-2 ${error ? "border-red-400" : "border-brand-500"}`}
        />
        {error && <p className="mt-0.5 whitespace-normal text-xs text-red-600">{error}</p>}
      </div>
    );
  }

  const href = current && link ? `${link}:${link === "tel" ? current.replace(/[^\d+]/g, "") : current}` : null;
  return (
    <div className="group/cell flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        onClick={open}
        title={current ? `${current} (click to edit)` : "Click to add"}
        className={`-mx-1 min-w-0 truncate rounded px-1 text-left hover:bg-white hover:ring-1 hover:ring-slate-300 ${current ? (link || bold ? "font-medium text-brand-700" : "") : "text-slate-400"}`}
      >
        {current ?? "--"}
      </button>
      {href && (
        <a href={href} className="shrink-0 text-slate-400 opacity-0 hover:text-brand-600 group-hover/cell:opacity-100" aria-label={link === "tel" ? "Call" : "Send email"} title={link === "tel" ? "Call" : "Send email"}>
          {link === "tel" ? (
            <svg viewBox="0 0 20 20" className="size-3.5" fill="currentColor"><path d="M2 3.5A1.5 1.5 0 013.5 2h1.15a1.5 1.5 0 011.46 1.16l.52 2.3a1.5 1.5 0 01-.42 1.4l-.9.9a11 11 0 005.53 5.53l.9-.9a1.5 1.5 0 011.4-.42l2.3.52A1.5 1.5 0 0118 13.35v1.15a1.5 1.5 0 01-1.5 1.5H15C8 16 2 10 2 3.5z" /></svg>
          ) : (
            <svg viewBox="0 0 20 20" className="size-3.5" fill="currentColor"><path d="M3 4a2 2 0 00-2 2v.4l9 5 9-5V6a2 2 0 00-2-2H3z" /><path d="M19 8.7l-9 5-9-5V14a2 2 0 002 2h14a2 2 0 002-2V8.7z" /></svg>
          )}
        </a>
      )}
      {saved && <span className="shrink-0 text-xs text-brand-600">✓</span>}
    </div>
  );
}

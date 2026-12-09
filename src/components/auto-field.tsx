"use client";

import clsx from "clsx";
import { type ReactNode, useEffect, useId, useRef, useState, useTransition } from "react";

type Option = { value: string; label: string };
type Result = { ok: true; value: string | null } | { ok: false; error: string };

/**
 * One field on a record's info panel that you edit right where it is. Text saves a moment after you stop
 * typing (and when you click away); dropdowns and dates save as soon as you pick. No Save button.
 */
export function AutoField({
  label,
  value,
  save,
  type = "text",
  options,
  emptyLabel = "Select…",
  placeholder,
  labelAction,
  big,
  hideLabel,
  rows = 3,
  hint,
  stacked,
}: {
  label: string;
  value: string | null;
  save: (value: string | null) => Promise<Result>;
  type?: "text" | "email" | "tel" | "number" | "date" | "textarea" | "select";
  options?: Option[];
  /** Label of the blank choice in a dropdown; null = no blank choice. */
  emptyLabel?: string | null;
  placeholder?: string;
  /** Small control shown next to the label, e.g. an Edit list button. */
  labelAction?: ReactNode;
  /** Large heading style, for the record's name. */
  big?: boolean;
  hideLabel?: boolean;
  rows?: number;
  hint?: ReactNode;
  /** Label above the value instead of beside it. */
  stacked?: boolean;
}) {
  const [draft, setDraft] = useState(value ?? "");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const saved = useRef(value ?? "");
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const inFlight = useRef<string | null>(null);
  const id = useId();

  // Pick up changes made elsewhere (another field, the board) unless this field is being edited.
  useEffect(() => {
    if (!focused.current && status !== "saving") {
      setDraft(value ?? "");
      saved.current = value ?? "";
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    if (status !== "saved") return;
    const t = setTimeout(() => setStatus("idle"), 1800);
    return () => clearTimeout(t);
  }, [status]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const commit = (next: string) => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (next.trim() === saved.current.trim()) {
      if (status === "error") {
        setStatus("idle");
        setError(null);
      }
      return;
    }
    if (inFlight.current !== null && inFlight.current.trim() === next.trim()) return;
    const mine = ++seq.current;
    inFlight.current = next;
    setStatus("saving");
    start(async () => {
      let r: Result;
      try {
        r = await save(next.trim() === "" ? null : next);
      } catch {
        r = { ok: false, error: "Couldn't save. Check your connection and try again." };
      }
      if (mine !== seq.current) return;
      inFlight.current = null;
      if (r.ok) {
        saved.current = r.value ?? "";
        setError(null);
        setStatus("saved");
      } else {
        setError(r.error);
        setStatus("error");
      }
    });
  };

  const change = (next: string, immediate: boolean) => {
    setDraft(next);
    if (immediate) return commit(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(next), 800);
  };

  const box = clsx(
    "-mx-2 w-[calc(100%+1rem)] rounded-md border bg-transparent px-2 py-1 outline-none transition-colors",
    "hover:border-slate-300 hover:bg-white focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100",
    error ? "border-red-400" : "border-transparent",
    big ? "text-xl font-semibold" : "text-sm",
  );
  const common = {
    id,
    "aria-label": label,
    onFocus: () => (focused.current = true),
    onBlur: (e: { currentTarget: { value: string } }) => {
      focused.current = false;
      commit(e.currentTarget.value);
    },
  };

  let control: ReactNode;
  if (type === "select") {
    const list = options ?? [];
    const extra = draft && !list.some((o) => o.value === draft) ? [{ value: draft, label: draft }] : [];
    control = (
      <select {...common} value={draft} onChange={(e) => change(e.target.value, true)} className={clsx(box, "cursor-pointer appearance-none pr-6", !draft && "text-slate-400")} style={{ backgroundImage: "none" }}>
        {emptyLabel !== null && <option value="">{emptyLabel}</option>}
        {[...list, ...extra].map((o) => (
          <option key={o.value} value={o.value} className="text-slate-900">{o.label}</option>
        ))}
      </select>
    );
  } else if (type === "textarea") {
    control = <textarea {...common} rows={rows} value={draft} placeholder={placeholder ?? "Add…"} onChange={(e) => change(e.target.value, false)} className={clsx(box, "resize-y placeholder:text-slate-400")} />;
  } else {
    control = (
      <input
        {...common}
        type={type === "number" ? "text" : type}
        value={draft}
        placeholder={placeholder ?? (big ? "Name" : "--")}
        inputMode={type === "number" ? "decimal" : undefined}
        onChange={(e) => change(e.target.value, type === "date")}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            setDraft(saved.current);
            if (timer.current) clearTimeout(timer.current);
            (e.target as HTMLInputElement).blur();
          }
        }}
        className={clsx(box, "placeholder:text-slate-400")}
      />
    );
  }

  const errorLine = error && <p className="mt-0.5 text-xs text-red-600">{error}</p>;
  const hintLine = hint && !error && <p className="mt-0.5 text-xs text-slate-400">{hint}</p>;
  const caret = type === "select" && (
    <span className="pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 text-slate-400">
      <svg viewBox="0 0 20 20" className="size-3.5" fill="currentColor"><path d="M5.3 7.3a1 1 0 011.4 0L10 10.6l3.3-3.3a1 1 0 111.4 1.4l-4 4a1 1 0 01-1.4 0l-4-4a1 1 0 010-1.4z" /></svg>
    </span>
  );

  // Side by side (label left, value right) like the old read-only panel; stacked for headings and long text.
  if (!hideLabel && !stacked && type !== "textarea") {
    return (
      <div className="grid min-w-0 grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-center gap-x-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5">
          <label htmlFor={id} className="text-sm text-slate-500">{label}</label>
          {labelAction}
        </div>
        <div className="relative min-w-0">
          {control}
          {caret}
          <span className="pointer-events-none absolute -top-3 right-0">
            <Status status={status} />
          </span>
        </div>
        {(errorLine || hintLine) && <div className="col-span-2">{errorLine}{hintLine}</div>}
      </div>
    );
  }

  return (
    <div className="min-w-0">
      {!hideLabel && (
        <div className="flex min-h-5 items-center justify-between gap-2">
          <label htmlFor={id} className="text-xs text-slate-500">
            {label}
          </label>
          <span className="flex items-center gap-2">
            <Status status={status} />
            {labelAction}
          </span>
        </div>
      )}
      <div className="relative">
        {control}
        {caret}
        {hideLabel && (
          <span className="pointer-events-none absolute -top-3 right-0">
            <Status status={status} />
          </span>
        )}
      </div>
      {errorLine}
      {hintLine}
    </div>
  );
}

function Status({ status }: { status: "idle" | "saving" | "saved" | "error" }) {
  if (status === "saving") return <span className="rounded bg-white px-1 text-[10px] text-slate-400">Saving…</span>;
  if (status === "saved") return <span className="rounded bg-white px-1 text-[10px] font-medium text-brand-600">✓ Saved</span>;
  return null;
}

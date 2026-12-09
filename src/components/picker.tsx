"use client";

import clsx from "clsx";
import { useState } from "react";
import { Caret, useOutsideClose } from "./menu";

/** HubSpot-style bold value with a caret that opens a list ("To-do ▾", "Alex Morgan ▾"). */
export function Picker<T extends string>({
  value,
  options,
  onChange,
  label,
  align = "left",
  children,
  className,
}: {
  value: T;
  options: readonly { key: T; label: string; dot?: string }[];
  onChange: (v: T) => void;
  /** Shown on the button instead of the selected option's label. */
  label?: React.ReactNode;
  align?: "left" | "right";
  /** Extra content at the bottom of the menu (e.g. a custom date input). */
  children?: (close: () => void) => React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  const current = options.find((o) => o.key === value);
  return (
    <div ref={ref} className={clsx("relative", className)}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 rounded py-0.5 text-sm font-semibold text-slate-900 hover:text-brand-700">
        {current?.dot && <span className={clsx("size-2.5 rounded-full", current.dot)} />}
        {label ?? current?.label ?? "None"}
        <Caret />
      </button>
      {open && (
        <div className={clsx("absolute z-50 mt-1 min-w-48 rounded-xl border border-slate-200 bg-white py-1 shadow-lg", align === "right" ? "right-0" : "left-0")}>
          <ul className="max-h-72 overflow-y-auto">
            {options.map((o) => (
              <li key={o.key}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(o.key);
                    setOpen(false);
                  }}
                  className={clsx("flex w-full items-center gap-2 whitespace-nowrap px-4 py-2 text-left text-sm hover:bg-slate-100", o.key === value && "bg-slate-50 font-medium")}
                >
                  {o.dot && <span className={clsx("size-2.5 rounded-full", o.dot)} />}
                  {o.label}
                </button>
              </li>
            ))}
          </ul>
          {children?.(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

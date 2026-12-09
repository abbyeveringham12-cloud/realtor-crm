"use client";

import { useState } from "react";
import { money } from "@/lib/format";
import { lifetimeValue, revenueBasis } from "@/lib/ltv";

/** Projected revenue range, with the lifetime value worked out underneath as you type. */
export function RevenueFields({ min, max }: { min?: string | null; max?: string | null }) {
  const [lo, setLo] = useState(min ?? "");
  const [hi, setHi] = useState(max ?? "");
  const ltv = lifetimeValue(lo, hi);
  const basis = revenueBasis(lo, hi);
  return (
    <>
      <fieldset>
        <legend className="label">Projected revenue</legend>
        <div className="flex items-center gap-2">
          <input id="revenueMin" name="revenueMin" type="number" min="0" step="1" placeholder="From" aria-label="Projected revenue from" value={lo} onChange={(e) => setLo(e.target.value)} className="input" />
          <span className="text-slate-400">to</span>
          <input id="revenueMax" name="revenueMax" type="number" min="0" step="1" placeholder="To" aria-label="Projected revenue to" value={hi} onChange={(e) => setHi(e.target.value)} className="input" />
        </div>
      </fieldset>
      <div>
        <p className="label">Lifetime value</p>
        <div className="input flex items-center justify-between bg-slate-50" aria-live="polite">
          <span className="font-medium">{ltv !== null ? money(ltv) : "—"}</span>
          <span className="text-xs text-slate-500">
            {basis !== null ? `5% of ${money(basis)}${lo && hi && lo !== hi ? " (middle of range)" : ""} × 5 years` : "Fills in from projected revenue"}
          </span>
        </div>
      </div>
    </>
  );
}

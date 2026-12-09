"use client";

import { useState } from "react";
import { DATE_PRESETS } from "@/lib/date-ranges";

/**
 * A "Create date"-style dropdown of HubSpot date presets. Choosing "Custom date range" shows two date boxes.
 * Fields join the form named by `form`, so it can sit outside that form's markup.
 */
export function DatePresetFilter({
  form,
  label,
  name,
  fromName,
  toName,
  value,
  from,
  to,
}: {
  form: string;
  label: string;
  name: string;
  fromName: string;
  toName: string;
  value?: string;
  from?: string;
  to?: string;
}) {
  const [preset, setPreset] = useState(value ?? "");
  return (
    <div className="flex items-center gap-1">
      <select
        name={name}
        form={form}
        value={preset}
        onChange={(e) => setPreset(e.target.value)}
        aria-label={label}
        title={DATE_PRESETS.find((p) => p.key === preset)?.hint}
        className="input w-auto"
      >
        <option value="">{`Any ${label.toLowerCase()}`}</option>
        {DATE_PRESETS.map((p) => (
          <option key={p.key} value={p.key} title={p.hint}>
            {p.label}
          </option>
        ))}
      </select>
      {preset === "custom" && (
        <>
          <input type="date" name={fromName} form={form} defaultValue={from ?? ""} aria-label={`${label} from`} className="input w-auto" />
          <span className="text-slate-400">–</span>
          <input type="date" name={toName} form={form} defaultValue={to ?? ""} aria-label={`${label} to`} className="input w-auto" />
        </>
      )}
    </div>
  );
}

"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  DEAL_STAGE_MODES,
  filterCount,
  filtersToParams,
  FILTER_PARAMS,
  SOURCE_MODES,
  TAG_MODES,
  type PeopleFilters,
} from "@/lib/people-filters";
import { SearchBox, useOutsideClose } from "./menu";
import { Icon } from "./nav-icons";

type Opt = { value: string; label: string };

/**
 * "Filters (n)" button on the People page. Opens a panel with Tags, Deal stage and Source rules
 * (like a follow-up CRM's smart-list filters); Apply puts them in the URL.
 */
export function PeopleFiltersPanel({
  value,
  tagOptions,
  stageOptions,
  sourceOptions,
  baseParams,
}: {
  value: PeopleFilters;
  tagOptions: Opt[];
  stageOptions: Opt[];
  sourceOptions: Opt[];
  /** The page's other URL params (search, other filters), kept when applying. */
  baseParams: Record<string, string | undefined>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(value);
  const ref = useOutsideClose(open, () => setOpen(false));
  useEffect(() => setF(value), [value]);
  const n = filterCount(value);

  const go = (next: PeopleFilters) => {
    const params: Record<string, string | undefined> = { ...baseParams, page: undefined };
    for (const k of FILTER_PARAMS) params[k] = undefined;
    Object.assign(params, filtersToParams(next));
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
    router.push(`/contacts${qs ? `?${qs}` : ""}`);
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={clsx(
          "flex items-center gap-1.5 rounded-md border px-3 py-1 text-sm font-semibold",
          n ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-300 text-slate-700 hover:bg-slate-50",
        )}
      >
        <svg viewBox="0 0 20 20" className="size-3.5" fill="currentColor" aria-hidden><path d="M3 4a1 1 0 011-1h12a1 1 0 01.8 1.6L12 10.9V16a1 1 0 01-1.4.9l-2-1A1 1 0 018 15v-4.1L3.2 4.6A1 1 0 013 4z" /></svg>
        Filters{n ? ` (${n})` : ""}
      </button>
      {open && (
        <div className="absolute left-0 z-40 mt-1 flex max-h-[75vh] w-80 flex-col rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto overscroll-contain">
            <Section
              title="Tags"
              icon="folder"
              modes={TAG_MODES}
              mode={f.tagMode}
              values={f.tags}
              options={tagOptions}
              onMode={(m) => setF({ ...f, tagMode: m })}
              onValues={(v) => setF({ ...f, tags: v })}
              valueModes={["any", "none"]}
            />
            <Section
              title="Deal stage"
              icon="deals"
              modes={DEAL_STAGE_MODES}
              mode={f.dsMode}
              values={f.ds}
              options={stageOptions}
              onMode={(m) => setF({ ...f, dsMode: m })}
              onValues={(v) => setF({ ...f, ds: v })}
              valueModes={["include", "exclude"]}
            />
            <Section
              title="Source"
              icon="spark"
              modes={SOURCE_MODES}
              mode={f.srcMode}
              values={f.src}
              options={sourceOptions}
              onMode={(m) => setF({ ...f, srcMode: m })}
              onValues={(v) => setF({ ...f, src: v })}
              valueModes={["include", "exclude"]}
            />
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-3 py-2">
            <button type="button" onClick={() => go({ tags: [], ds: [], src: [] })} className="text-sm text-brand-700 hover:underline">
              Clear filters
            </button>
            <button type="button" onClick={() => go(f)} className="btn-primary px-4 py-1.5 text-sm">
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Section<M extends string>({
  title,
  icon,
  modes,
  mode,
  values,
  options,
  onMode,
  onValues,
  valueModes,
}: {
  title: string;
  icon: "folder" | "deals" | "spark";
  modes: readonly { key: M; label: string }[];
  mode?: M;
  values: string[];
  options: Opt[];
  onMode: (m: M | undefined) => void;
  onValues: (v: string[]) => void;
  valueModes: M[];
}) {
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState("");
  const shown = options.filter((o) => !values.includes(o.value) && o.label.toLowerCase().includes(q.toLowerCase()));
  const label = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  return (
    <div className="px-4 py-3 text-sm">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="flex items-center gap-2 font-semibold text-slate-800">
          <Icon name={icon} className="size-4 text-slate-500" />
          {title}
        </span>
        {mode && (
          <button type="button" onClick={() => { onMode(undefined); onValues([]); }} className="text-xs text-slate-400 hover:text-slate-700">
            Reset
          </button>
        )}
      </div>
      <div className="space-y-1">
        {modes.map((m) => (
          <div key={m.key}>
            <label className="flex cursor-pointer items-center gap-2 py-0.5">
              <input type="radio" checked={mode === m.key} onChange={() => onMode(m.key)} className="size-4 accent-[#06403f]" />
              {m.label}
            </label>
            {mode === m.key && valueModes.includes(m.key) && (
              <div className="ml-6 mt-1 space-y-1.5">
                {values.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {values.map((v) => (
                      <span key={v} className="flex items-center gap-1 rounded-full bg-brand-50 py-0.5 pl-2 pr-1 text-xs font-medium text-brand-700">
                        {label(v)}
                        <button type="button" onClick={() => onValues(values.filter((x) => x !== v))} className="rounded-full px-1 hover:bg-brand-100" aria-label={`Remove ${label(v)}`}>
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => { setQ(""); setPicking((p) => !p); }}
                    className="flex size-6 items-center justify-center rounded-full bg-brand-600 text-white hover:bg-brand-700"
                    aria-label={`Add ${title.toLowerCase()}`}
                  >
                    <svg viewBox="0 0 20 20" className="size-3.5" fill="currentColor" aria-hidden><path d="M10 4a1 1 0 011 1v4h4a1 1 0 110 2h-4v4a1 1 0 11-2 0v-4H5a1 1 0 110-2h4V5a1 1 0 011-1z" /></svg>
                  </button>
                  {picking && (
                    <div className="absolute left-0 z-50 mt-1 w-64 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                      <SearchBox value={q} onChange={setQ} onEnter={() => shown[0] && onValues([...values, shown[0].value])} />
                      <ul className="max-h-56 overflow-y-auto overscroll-contain">
                        {shown.map((o) => (
                          <li key={o.value}>
                            <button type="button" onClick={() => onValues([...values, o.value])} className="block w-full px-4 py-2 text-left hover:bg-slate-100">
                              {o.label}
                            </button>
                          </li>
                        ))}
                        {shown.length === 0 && <li className="px-4 py-2 text-slate-400">No matches</li>}
                      </ul>
                      <button type="button" onClick={() => setPicking(false)} className="block w-full border-t border-slate-100 px-4 pt-2 pb-1 text-left text-xs text-brand-700 hover:underline">
                        Done
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

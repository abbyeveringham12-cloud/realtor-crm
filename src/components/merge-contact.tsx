"use client";

import clsx from "clsx";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { mergeContacts, mergePreview, searchMergeCandidates, type MergePreview } from "@/lib/record-actions";

type Candidate = { id: string; name: string; email: string | null; phone: string | null };

/** "Merge" button on a contact page: pick the duplicate, choose which record stays, merge. */
export function MergeContactButton({ contactId }: { contactId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-secondary w-full">
        Merge with another contact
      </button>
      {open && <MergeDialog contactId={contactId} onClose={() => setOpen(false)} />}
    </>
  );
}

function MergeDialog({ contactId, onClose }: { contactId: string; onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Candidate[] | null>(null);
  const [self, setSelf] = useState<MergePreview | null>(null);
  const [other, setOther] = useState<MergePreview | null>(null);
  const [keep, setKeep] = useState<"this" | "other">("this");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    mergePreview(contactId).then(setSelf);
  }, [contactId]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (!q.trim()) return setResults(null);
      searchMergeCandidates(q, contactId).then(setResults);
    }, 200);
    return () => clearTimeout(t);
  }, [q, contactId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !pending && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, pending]);

  const pick = (c: Candidate) => {
    setOther({ id: c.id, name: c.name, email: c.email, phone: c.phone, counts: { activities: 0, deals: 0, agreements: 0 } });
    mergePreview(c.id).then((p) => p && setOther(p));
  };

  const keepRec = keep === "this" ? self : other;
  const goneRec = keep === "this" ? other : self;

  const merge = () => {
    if (!keepRec || !goneRec) return;
    start(async () => {
      const r = await mergeContacts(keepRec.id, goneRec.id);
      if (!r.ok) return setError(r.error);
      onClose();
      if (r.id !== contactId) router.push(`/contacts/${r.id}`);
      else router.refresh();
    });
  };

  return (
    <div className="fixed inset-0 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !pending && onClose()}>
      <div role="dialog" aria-label="Merge contacts" className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-y-auto rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="text-base font-semibold">Merge contacts</h2>
          <button type="button" onClick={onClose} disabled={pending} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Close">
            <svg viewBox="0 0 20 20" className="size-5" fill="currentColor"><path d="M5.3 5.3a1 1 0 011.4 0L10 8.6l3.3-3.3a1 1 0 111.4 1.4L11.4 10l3.3 3.3a1 1 0 01-1.4 1.4L10 11.4l-3.3 3.3a1 1 0 01-1.4-1.4L8.6 10 5.3 6.7a1 1 0 010-1.4z" /></svg>
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {!other ? (
            <div>
              <label className="label" htmlFor="merge-search">Find the duplicate contact</label>
              <input id="merge-search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or phone" className="input" />
              <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 empty:hidden">
                {results?.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => pick(c)} className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50">
                      <span className="font-medium">{c.name}</span>
                      <span className="block text-xs text-slate-500">{[c.email, c.phone].filter(Boolean).join(" · ") || "No email or phone"}</span>
                    </button>
                  </li>
                ))}
                {results && results.length === 0 && <li className="px-3 py-2 text-sm text-slate-400">No matching contacts.</li>}
              </ul>
            </div>
          ) : (
            <>
              <p className="text-sm text-slate-600">Pick the record to keep. Everything from the other one moves onto it.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  { key: "this" as const, rec: self },
                  { key: "other" as const, rec: other },
                ].map(({ key, rec }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setKeep(key)}
                    className={clsx("rounded-xl border-2 p-3 text-left text-sm", keep === key ? "border-brand-600 bg-brand-50" : "border-slate-200 hover:border-slate-300")}
                  >
                    <span className={clsx("mb-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold", keep === key ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-500")}>
                      {keep === key ? "Keep" : "Merge in"}
                    </span>
                    <span className="block font-medium">{rec?.name ?? "…"}{key === "this" && <span className="font-normal text-slate-400"> (this page)</span>}</span>
                    <span className="block truncate text-xs text-slate-500">{rec?.email ?? "No email"}</span>
                    <span className="block text-xs text-slate-500">{rec?.phone ?? "No phone"}</span>
                    {rec && (
                      <span className="mt-1 block text-xs text-slate-500">
                        {rec.counts.activities} activities · {rec.counts.deals} deals
                      </span>
                    )}
                  </button>
                ))}
              </div>
              {goneRec && keepRec && (
                <div className="rounded-lg bg-amber-50 p-3 text-sm text-slate-700">
                  <p>
                    <b>{goneRec.name}</b>&rsquo;s emails, texts, calls, notes, tasks, deals and agreements move to <b>{keepRec.name}</b>. Groups are combined and any blank
                    fields are filled in. Then {goneRec.name}&rsquo;s separate record is deleted.
                  </p>
                  <p className="mt-1 text-xs text-slate-500">This can&rsquo;t be undone. Details that differ (like a second email) are saved in a note on the timeline.</p>
                </div>
              )}
              {error && <p className="text-sm text-red-600">{error}</p>}
              <div className="flex gap-2">
                <button type="button" onClick={merge} disabled={pending || !self} className="btn-primary flex-1">
                  {pending ? "Merging…" : "Merge contacts"}
                </button>
                <button type="button" onClick={() => setOther(null)} disabled={pending} className="btn-secondary">Back</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

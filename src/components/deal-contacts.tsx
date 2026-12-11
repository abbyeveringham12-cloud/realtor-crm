"use client";

import clsx from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { searchRecipientContacts, type RecipientOption } from "@/lib/actions";
import { addDealContact, makeMainDealContact, removeDealContact } from "@/lib/deal-contact-actions";
import { AutoField } from "./auto-field";
import { useOutsideClose } from "./menu";

type Extra = { id: string; name: string; detail: string | null };
type Result = { ok: true; value: string | null } | { ok: false; error: string };

/**
 * The deal's Contact field plus a + button to add more contacts from the CRM (searchable drop-down).
 * The first contact stays the main one; extras are listed underneath with Make main and × buttons.
 */
export function DealContacts({
  dealId,
  mainContactId,
  options,
  save,
  extras,
}: {
  dealId: string;
  mainContactId: string | null;
  options: { value: string; label: string }[];
  save: (value: string | null) => Promise<Result>;
  extras: Extra[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<RecipientOption[] | null>(null);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ref = useOutsideClose(open, () => setOpen(false));
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!open) return;
    const n = ++seq.current;
    const t = setTimeout(() => {
      searchRecipientContacts(q).then((r) => {
        if (n === seq.current) {
          setResults(r);
          setActive(0);
        }
      });
    }, q ? 120 : 0);
    return () => clearTimeout(t);
  }, [q, open]);

  const taken = new Set([mainContactId, ...extras.map((e) => e.id)]);
  const shown = (results ?? []).filter((r) => !taken.has(r.id));

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error);
      router.refresh();
    });

  const add = (r: RecipientOption) => {
    setOpen(false);
    setQ("");
    run(() => addDealContact(dealId, r.id));
  };

  const plus = (
    <button
      type="button"
      onClick={() => {
        setOpen((o) => !o);
        setTimeout(() => inputRef.current?.focus(), 0);
      }}
      title="Add another contact to this deal"
      aria-label="Add another contact to this deal"
      className="flex size-5 items-center justify-center rounded-full border border-brand-500 text-sm leading-none text-brand-700 hover:bg-brand-50"
    >
      +
    </button>
  );

  return (
    <div ref={ref} className="relative space-y-1">
      <AutoField label="Contact" type="select" value={mainContactId} save={save} options={options} emptyLabel="No contact" labelAction={plus} />

      {extras.length > 0 && (
        <ul className="space-y-1 pl-2">
          {extras.map((e) => (
            <li key={e.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                <Link href={`/contacts/${e.id}`} className="block truncate font-medium text-brand-700 hover:underline">{e.name}</Link>
                {e.detail && <span className="block truncate text-xs text-slate-500">{e.detail}</span>}
              </span>
              <button type="button" disabled={pending} onClick={() => run(() => makeMainDealContact(dealId, e.id))} className="shrink-0 text-xs text-slate-500 hover:text-brand-700" title="Make this the main contact">
                Make main
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => removeDealContact(dealId, e.id))}
                aria-label={`Remove ${e.name} from this deal`}
                title="Remove from this deal"
                className="flex size-6 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      {pending && <p className="pl-2 text-xs text-slate-400">Saving…</p>}
      {error && <p className="pl-2 text-xs text-red-600">{error}</p>}

      {open && (
        <div className="absolute left-0 right-0 top-8 z-40 rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="p-2">
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, shown.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (shown[active]) add(shown[active]!);
                }
              }}
              placeholder="Search contacts by name, email or phone…"
              className="input text-base md:text-sm"
              aria-label="Search contacts to add to this deal"
            />
          </div>
          <ul className="max-h-64 overflow-y-auto border-t border-slate-100 py-1">
            {results === null && <li className="px-3 py-2 text-sm text-slate-400">Loading…</li>}
            {shown.map((r, i) => (
              <li key={r.id}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => add(r)}
                  className={clsx("flex w-full items-center justify-between gap-3 px-3 py-2 text-left", i === active && "bg-slate-100")}
                >
                  <span className="truncate text-sm font-medium">{r.name}</span>
                  <span className="truncate text-xs text-slate-500">{r.email ?? r.phone ?? ""}</span>
                </button>
              </li>
            ))}
            {results !== null && shown.length === 0 && (
              <li className="px-3 py-2 text-sm text-slate-400">{q ? "No contacts match." : "No more contacts to add."}</li>
            )}
          </ul>
          <Link href={`/contacts/new`} className="block border-t border-slate-100 px-3 py-2 text-xs text-brand-700 hover:underline">
            Not in the CRM yet? Create a contact first.
          </Link>
        </div>
      )}
    </div>
  );
}

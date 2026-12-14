"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { EditableOption, OptionKind } from "@/lib/contact-options";
import { addContactOption, contactOptionUsage, removeContactOption, renameContactOption } from "@/lib/record-actions";

const WORDS: Record<OptionKind, { title: string; one: string; removeNote: (n: number) => string }> = {
  group: {
    title: "Edit tags",
    one: "tag",
    removeNote: (n) => (n ? `${n} ${n === 1 ? "contact" : "contacts"} will lose this tag.` : "No contacts have this tag."),
  },
  lead_source: {
    title: "Edit lead sources",
    one: "lead source",
    removeNote: (n) => (n ? `${n} ${n === 1 ? "contact uses" : "contacts use"} it and will go back to blank.` : "No contacts use it."),
  },
  lead_status: {
    title: "Edit stages",
    one: "stage",
    removeNote: (n) => (n ? `${n} ${n === 1 ? "contact is" : "contacts are"} in this stage and will go back to blank.` : "No contacts are in this stage."),
  },
};

/** Round "+" button that opens the list editor with the "New …" box ready to type in. */
export function AddOptionButton({ kind, options, editable }: { kind: OptionKind; options: EditableOption[]; editable: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex size-5 items-center justify-center rounded-full bg-brand-600 text-white hover:bg-brand-700"
        title={`Add a new ${WORDS[kind].one}`}
        aria-label={`Add a new ${WORDS[kind].one}`}
      >
        <svg viewBox="0 0 20 20" className="size-3" fill="currentColor" aria-hidden><path d="M10 4a1 1 0 011 1v4h4a1 1 0 110 2h-4v4a1 1 0 11-2 0v-4H5a1 1 0 110-2h4V5a1 1 0 011-1z" /></svg>
      </button>
      {open && <OptionsEditor kind={kind} options={options} editable={editable} focusAdd onClose={() => setOpen(false)} />}
    </>
  );
}

/** Small pencil button that opens the editor for the Groups or Lead source list. */
export function EditOptionsButton({ kind, options, editable }: { kind: OptionKind; options: EditableOption[]; editable: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-0.5 rounded px-1 text-[11px] font-medium text-brand-700 hover:bg-brand-50"
        title={WORDS[kind].title}
      >
        <svg viewBox="0 0 20 20" className="size-3" fill="currentColor" aria-hidden><path d="M13.6 2.6a2 2 0 012.8 2.8l-9 9-3.9 1.1 1.1-3.9 9-9z" /></svg>
        Edit
      </button>
      {open && <OptionsEditor kind={kind} options={options} editable={editable} onClose={() => setOpen(false)} />}
    </>
  );
}

function OptionsEditor({ kind, options, editable, onClose, focusAdd }: { kind: OptionKind; options: EditableOption[]; editable: boolean; onClose: () => void; focusAdd?: boolean }) {
  const router = useRouter();
  const words = WORDS[kind];
  const [list, setList] = useState(options);
  const [adding, setAdding] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState<{ id: string; label: string; count: number | null } | null>(null);
  const addRef = useRef<HTMLInputElement>(null);
  useEffect(() => setList(options), [options]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return setError(r.error);
      setError(null);
      after?.();
      router.refresh();
    });

  const add = () => {
    const label = adding.trim();
    if (!label) return addRef.current?.focus();
    run(() => addContactOption(kind, label), () => {
      setAdding("");
      setList((l) => [...l, { id: null, value: label, label }]);
      addRef.current?.focus();
    });
  };

  const askRemove = (o: EditableOption) => {
    if (!o.id) return;
    setConfirm({ id: o.id, label: o.label, count: null });
    contactOptionUsage(o.id).then((count) => setConfirm((c) => (c && c.id === o.id ? { ...c, count } : c)));
  };

  return (
    <div className="fixed inset-0 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] z-50 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={words.title} className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="text-base font-semibold">{words.title}</h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Close">
            <svg viewBox="0 0 20 20" className="size-5" fill="currentColor"><path d="M5.3 5.3a1 1 0 011.4 0L10 8.6l3.3-3.3a1 1 0 111.4 1.4L11.4 10l3.3 3.3a1 1 0 01-1.4 1.4L10 11.4l-3.3 3.3a1 1 0 01-1.4-1.4L8.6 10 5.3 6.7a1 1 0 010-1.4z" /></svg>
          </button>
        </div>

        {!editable ? (
          <p className="px-5 py-4 text-sm text-slate-600">This list can be edited once the database update for it has been run. Ask Claude to run it.</p>
        ) : (
          <>
            <p className="px-5 pt-3 text-xs text-slate-500">Click a name to rename it. Changes save on their own.{kind === "lead_status" && " Built-in stages can't be renamed or removed."}</p>
            <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-2">
              {list.map((o) => (
                <li key={o.id ?? o.value}>
                  {confirm?.id === o.id ? (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm">
                      <p className="font-medium">Remove &ldquo;{o.label}&rdquo;?</p>
                      <p className="mt-0.5 text-slate-600">{confirm.count === null ? "Checking who uses it…" : words.removeNote(confirm.count)}</p>
                      <div className="mt-2 flex gap-2">
                        <button type="button" disabled={pending} onClick={() => run(() => removeContactOption(o.id!), () => { setList((l) => l.filter((x) => x.id !== o.id)); setConfirm(null); })} className="rounded-md bg-red-600 px-3 py-1 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60">
                          Remove
                        </button>
                        <button type="button" onClick={() => setConfirm(null)} className="rounded-md px-3 py-1 text-sm hover:bg-white">Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <OptionRow option={o} disabled={!o.id || pending} onRename={(label) => run(() => renameContactOption(o.id!, label), () => setList((l) => l.map((x) => (x.id === o.id ? { ...x, label } : x))))} onRemove={() => askRemove(o)} />
                  )}
                </li>
              ))}
              {list.length === 0 && <li className="px-2 py-2 text-sm text-slate-400">Nothing here yet.</li>}
            </ul>
            <div className="border-t border-slate-200 px-5 py-3">
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  add();
                }}
              >
                <input ref={addRef} autoFocus={focusAdd} value={adding} onChange={(e) => setAdding(e.target.value)} placeholder={`New ${words.one}`} aria-label={`New ${words.one}`} className="input flex-1" />
                <button className="btn-primary shrink-0" disabled={pending}>+ Add</button>
              </form>
              {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
              {pending && !error && <p className="mt-2 text-xs text-slate-400">Saving…</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function OptionRow({ option, disabled, onRename, onRemove }: { option: EditableOption; disabled: boolean; onRename: (label: string) => void; onRemove: () => void }) {
  const [draft, setDraft] = useState(option.label);
  useEffect(() => setDraft(option.label), [option.label]);
  const commit = () => {
    const v = draft.trim();
    if (!v) return setDraft(option.label);
    if (v !== option.label) onRename(v);
  };
  return (
    <div className="group flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-50">
      <input
        value={draft}
        disabled={disabled}
        aria-label={`Rename ${option.label}`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            e.stopPropagation();
            setDraft(option.label);
          }
        }}
        className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1.5 text-sm outline-none hover:border-slate-300 focus:border-brand-500 focus:bg-white"
      />
      <button type="button" disabled={disabled} onClick={onRemove} className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40" aria-label={`Remove ${option.label}`} title="Remove">
        <svg viewBox="0 0 20 20" className="size-4" fill="currentColor"><path d="M8 2a1 1 0 00-1 1v1H4a1 1 0 000 2h12a1 1 0 100-2h-3V3a1 1 0 00-1-1H8zM5 8h10l-.8 8.1A2 2 0 0112.2 18H7.8a2 2 0 01-2-1.9L5 8z" /></svg>
      </button>
    </div>
  );
}

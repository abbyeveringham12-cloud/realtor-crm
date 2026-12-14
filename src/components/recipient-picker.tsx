"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { groupCounts, searchRecipientContacts, stageRecipientCounts, type RecipientOption } from "@/lib/actions";
import { CONTACT_GROUPS, groupLabel, isTyped, TYPED_PREFIX, typedContact, type ContactGroup, type GroupOption } from "@/lib/groups";
import { Caret, useOutsideClose } from "./menu";

/** A typed address (someone who isn't a contact) has id "email:<address>". */
export type PickedContact = { id: string; name: string; detail: string | null };
export { isTyped };

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
export type PickedStage = { id: string; label: string };

/**
 * "To" box for sending a template: type to search contacts live, click one to add it as a bubble,
 * or add a whole group from the Groups menu. Each bubble has an × to remove it.
 * For emails, a full address can also be typed (or pasted) to send to someone who isn't a contact.
 */
export function RecipientPicker({
  kind,
  contacts,
  groups,
  stages,
  onContacts,
  onGroups,
  onStages,
  groupOptions = CONTACT_GROUPS,
}: {
  groupOptions?: GroupOption[];
  kind: "email" | "sms";
  contacts: PickedContact[];
  groups: ContactGroup[];
  stages: PickedStage[];
  onContacts: (c: PickedContact[]) => void;
  onGroups: (g: ContactGroup[]) => void;
  onStages: (s: PickedStage[]) => void;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<RecipientOption[] | null>(null);
  const [active, setActive] = useState(0);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [stagesOpen, setStagesOpen] = useState(false);
  const [stageList, setStageList] = useState<{ id: string; label: string; deals: number }[] | null>(null);
  const stageRef = useOutsideClose(stagesOpen, () => setStagesOpen(false));
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useOutsideClose(open, () => setOpen(false));
  const groupRef = useOutsideClose(groupsOpen, () => setGroupsOpen(false));
  const seq = useRef(0);

  // Live search: every keystroke narrows the list (debounced a little so typing stays smooth).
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

  useEffect(() => {
    if (groupsOpen && !counts) groupCounts().then(setCounts);
  }, [groupsOpen, counts]);

  useEffect(() => {
    if (stagesOpen && !stageList) stageRecipientCounts().then(setStageList);
  }, [stagesOpen, stageList]);

  const picked = new Set(contacts.map((c) => c.id));
  const shown = (results ?? []).filter((r) => !picked.has(r.id));
  const detailOf = (r: RecipientOption) => (kind === "email" ? r.email : r.phone);

  // A full email address typed in the box can be added as-is, unless a contact with that address is listed.
  const typedAddress = q.trim().toLowerCase();
  const canType =
    kind === "email" &&
    EMAIL_RE.test(typedAddress) &&
    !picked.has(`${TYPED_PREFIX}${typedAddress}`) &&
    !contacts.some((c) => c.detail?.toLowerCase() === typedAddress) &&
    !shown.some((r) => r.email?.trim().toLowerCase() === typedAddress);
  const options: ({ typed: string } | RecipientOption)[] = [...(canType ? [{ typed: typedAddress }] : []), ...shown];

  const add = (r: RecipientOption) => {
    onContacts([...contacts, { id: r.id, name: r.name, detail: detailOf(r) }]);
    setQ("");
    inputRef.current?.focus();
  };
  const addTyped = (addresses: string[]) => {
    const have = new Set(contacts.map((c) => c.detail?.toLowerCase() ?? c.id));
    const fresh = [...new Set(addresses.map((a) => a.trim().toLowerCase()))].filter((a) => EMAIL_RE.test(a) && !have.has(a));
    if (fresh.length) onContacts([...contacts, ...fresh.map(typedContact)]);
    setQ("");
    inputRef.current?.focus();
  };
  const choose = (o: { typed: string } | RecipientOption) => ("typed" in o ? addTyped([o.typed]) : add(o));

  return (
    <div className="flex flex-wrap items-start gap-2">
      <div ref={boxRef} className="relative min-w-[260px] flex-1">
        <div
          onClick={() => {
            setOpen(true);
            inputRef.current?.focus();
          }}
          className={clsx(
            "flex min-h-[42px] cursor-text flex-wrap items-center gap-1.5 rounded-md border bg-white px-2 py-1.5",
            open ? "border-brand-500 ring-1 ring-brand-500" : "border-slate-300",
          )}
        >
          {groups.map((g) => (
            <Bubble key={g} label={`${groupLabel(g, groupOptions)} (tag)`} tone="group" onRemove={() => onGroups(groups.filter((x) => x !== g))} />
          ))}
          {stages.map((st) => (
            <Bubble key={st.id} label={`${st.label} (deal stage)`} tone="group" onRemove={() => onStages(stages.filter((x) => x.id !== st.id))} />
          ))}
          {contacts.map((c) => (
            <Bubble
              key={c.id}
              label={c.name}
              title={isTyped(c) ? "Not a CRM contact" : (c.detail ?? (kind === "email" ? "No email address" : "No phone number"))}
              warn={!c.detail}
              onRemove={() => onContacts(contacts.filter((x) => x.id !== c.id))}
            />
          ))}
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onPaste={(e) => {
              if (kind !== "email") return;
              const found = e.clipboardData.getData("text").match(/[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+/g);
              if (found && found.length > 1) {
                e.preventDefault();
                addTyped(found);
              }
            }}
            onKeyDown={(e) => {
              if (canType && [",", ";", " ", "Tab"].includes(e.key)) {
                if (e.key !== "Tab") e.preventDefault();
                addTyped([typedAddress]);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, options.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (options[active]) choose(options[active]!);
              } else if (e.key === "Backspace" && !q) {
                if (contacts.length) onContacts(contacts.slice(0, -1));
                else if (groups.length) onGroups(groups.slice(0, -1));
                else if (stages.length) onStages(stages.slice(0, -1));
              }
            }}
            placeholder={
              contacts.length || groups.length || stages.length
                ? kind === "email" ? "Add another contact or email…" : "Add another contact…"
                : kind === "email" ? "Type a contact's name or any email address…" : "Type a contact's name…"
            }
            className="min-w-[160px] flex-1 px-1 py-0.5 text-sm outline-none"
            aria-label={kind === "email" ? "Search contacts or type an email address" : "Search contacts to add"}
          />
        </div>
        {open && (
          <ul className="absolute left-0 right-0 z-40 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
            {canType && (
              <li>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(0)}
                  onClick={() => addTyped([typedAddress])}
                  className={clsx("flex w-full items-center justify-between gap-3 px-4 py-2 text-left", active === 0 && "bg-slate-100")}
                >
                  <span className="truncate text-sm font-medium">Send to {typedAddress}</span>
                  {results !== null && <span className="shrink-0 text-xs text-slate-500">not a contact</span>}
                </button>
              </li>
            )}
            {results === null && !canType && <li className="px-4 py-2 text-sm text-slate-400">Searching…</li>}
            {shown.map((r, j) => {
              const i = j + (canType ? 1 : 0);
              return (
              <li key={r.id}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => add(r)}
                  className={clsx("flex w-full items-center justify-between gap-3 px-4 py-2 text-left", i === active && "bg-slate-100")}
                >
                  <span className="truncate text-sm font-medium">{r.name}</span>
                  <span className={clsx("truncate text-xs", detailOf(r) ? "text-slate-500" : "text-amber-600")}>
                    {detailOf(r) ?? (kind === "email" ? "no email" : "no phone")}
                  </span>
                </button>
              </li>
              );
            })}
            {results !== null && shown.length === 0 && !canType && (
              <li className="px-4 py-2 text-sm text-slate-400">
                {q ? (kind === "email" ? "No contacts match. Type a full email address to send to someone who isn't a contact." : "No contacts match.") : "Everyone's already added."}
              </li>
            )}
          </ul>
        )}
      </div>

      <div ref={groupRef} className="relative shrink-0">
        <button type="button" onClick={() => setGroupsOpen((o) => !o)} className="flex h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium hover:border-brand-500">
          Tags <Caret />
        </button>
        {groupsOpen && (
          <ul className="absolute right-0 z-40 mt-1 max-h-80 w-60 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
            {groupOptions.map((g) => {
              const on = groups.includes(g.value);
              return (
                <li key={g.value}>
                  <button
                    type="button"
                    onClick={() => {
                      onGroups(on ? groups.filter((x) => x !== g.value) : [...groups, g.value]);
                      setGroupsOpen(false);
                    }}
                    className={clsx("flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:bg-slate-100", on && "font-medium")}
                  >
                    <span>{on ? "✓ " : ""}{g.label}</span>
                    <span className="text-xs text-slate-500">{counts ? `${counts[g.value] ?? 0} ${(counts[g.value] ?? 0) === 1 ? "contact" : "contacts"}` : "…"}</span>
                  </button>
                </li>
              );
            })}
            <li className="border-t border-slate-100 px-4 pt-2 pb-1 text-xs text-slate-400">Change who&apos;s tagged from the Tags field on People.</li>
          </ul>
        )}
      </div>

      <div ref={stageRef} className="relative shrink-0">
        <button type="button" onClick={() => setStagesOpen((o) => !o)} className="flex h-[42px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium hover:border-brand-500">
          Deal stage <Caret />
        </button>
        {stagesOpen && (
          <ul className="absolute right-0 z-40 mt-1 max-h-80 w-80 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
            {stageList === null && <li className="px-4 py-2 text-sm text-slate-400">Loading…</li>}
            {(stageList ?? []).map((st) => {
              const on = stages.some((x) => x.id === st.id);
              return (
                <li key={st.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onStages(on ? stages.filter((x) => x.id !== st.id) : [...stages, { id: st.id, label: st.label }]);
                      setStagesOpen(false);
                    }}
                    className={clsx("flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm hover:bg-slate-100", on && "font-medium")}
                  >
                    <span className="truncate">{on ? "✓ " : ""}{st.label}</span>
                    <span className="shrink-0 text-xs text-slate-500">{st.deals} {st.deals === 1 ? "deal" : "deals"}</span>
                  </button>
                </li>
              );
            })}
            <li className="border-t border-slate-100 px-4 pt-2 pb-1 text-xs text-slate-400">Sends to the contact on each deal in that stage.</li>
          </ul>
        )}
      </div>
    </div>
  );
}

function Bubble({ label, title, tone, warn, onRemove }: { label: string; title?: string; tone?: "group"; warn?: boolean; onRemove: () => void }) {
  return (
    <span
      title={title}
      className={clsx(
        "inline-flex items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-sm",
        tone === "group" ? "bg-[#06403f] text-white" : warn ? "bg-amber-50 text-amber-800 ring-1 ring-amber-300" : "bg-brand-50 text-brand-800 ring-1 ring-brand-200",
      )}
    >
      {label}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        aria-label={`Remove ${label}`}
        className={clsx("flex size-4 items-center justify-center rounded-full text-xs leading-none", tone === "group" ? "hover:bg-white/20" : "hover:bg-black/10")}
      >
        ×
      </button>
    </span>
  );
}

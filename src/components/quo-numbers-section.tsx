"use client";

import { useState, useTransition } from "react";
import { setQuoNumber } from "@/lib/actions";
import type { QuoInbox } from "@/lib/quo-api";
import { DEFAULT_QUO_FROM } from "@/lib/quo-defaults";

export type TextingMember = { id: string; name: string; quoPhoneNumberId: string | null };

const pretty = (e164: string) => {
  const d = e164.replace(/\D/g, "");
  return d.length === 11 && d.startsWith("1") ? `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}` : e164;
};
const label = (i: QuoInbox) => `${pretty(i.number)}${i.name ? ` · ${i.name}` : ""}`;

/** Settings > Texting: which Quo number each person texts from. */
export function QuoNumbersSection({ members, inboxes, meId, canManage }: { members: TextingMember[]; inboxes: QuoInbox[]; meId: string; canManage: boolean }) {
  const [pending, start] = useTransition();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(members.map((m) => [m.id, m.quoPhoneNumberId ?? ""])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const main = inboxes.find((i) => i.number.replace(/\D/g, "") === DEFAULT_QUO_FROM.replace(/\D/g, ""));

  const change = (userId: string, id: string) => {
    const before = values[userId] ?? "";
    setValues((v) => ({ ...v, [userId]: id }));
    start(async () => {
      const r = await setQuoNumber(userId, id || null);
      if (r.ok) setMsg({ ok: true, text: "Saved." });
      else {
        setValues((v) => ({ ...v, [userId]: before }));
        setMsg({ ok: false, text: r.error });
      }
    });
  };

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {members.map((m) => {
          const canEdit = m.id === meId || canManage;
          const v = values[m.id] ?? "";
          const missing = v && !inboxes.some((i) => i.id === v);
          return (
            <li key={m.id} className="space-y-1.5 px-3 py-2.5 text-sm">
              <p className="font-medium">
                {m.name}
                {m.id === meId && <span className="ml-1 text-slate-400">(you)</span>}
              </p>
              <select
                value={missing ? "" : v}
                disabled={!canEdit || pending}
                onChange={(e) => change(m.id, e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="">Main line{main ? ` (${label(main)})` : ""}</option>
                {inboxes.map((i) => (
                  <option key={i.id} value={i.id}>
                    {label(i)}
                    {i.users.length ? ` (${i.users.join(", ")})` : ""}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
      </ul>
      {msg && <p className={`text-sm ${msg.ok ? "text-brand-700" : "text-red-600"}`}>{msg.text}</p>}
      <p className="text-xs text-slate-500">
        The list comes straight from Quo, so a new number shows up here as soon as it&apos;s added in Quo. You can still switch numbers on any single text
        with the From menu.
      </p>
    </div>
  );
}

"use client";

import { brand } from "@brand";
import { useRef, useState, useTransition } from "react";
import { inviteTeammate, removeTeammate, resendInvite } from "@/lib/actions";

export type TeamMember = { id: string; name: string; email: string; admin: boolean; gmail: boolean; bookingLink: string | null; joined: boolean };

/** Settings > Team: everyone with access, and (for admins) inviting and removing people. */
export function TeamSection({ members, meId, canManage }: { members: TeamMember[]; meId: string; canManage: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const run = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? (r.message ? { ok: true, text: r.message } : null) : { ok: false, text: r.error });
      if (r.ok) formRef.current?.reset();
      setConfirming(null);
    });

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {m.name !== m.email ? m.name : m.email}
                {m.id === meId && <span className="ml-1 text-slate-400">(you)</span>}
              </p>
              <p className="truncate text-xs text-slate-500">
                {m.name !== m.email && <>{m.email} · </>}
                {!m.joined ? "Invited, hasn't signed in yet" : m.gmail ? "Gmail connected" : "Gmail not connected"}
                {m.bookingLink && <> · /book/{m.bookingLink}</>}
              </p>
            </div>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${m.admin ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-600"}`}>
              {m.admin ? "Admin" : "Member"}
            </span>
            {canManage && !m.admin && m.id !== meId && (
              <span className="flex items-center gap-3 text-xs">
                {!m.joined && (
                  <button type="button" disabled={pending} className="text-brand-700 hover:underline" onClick={() => run(() => resendInvite(m.id))}>
                    Resend invite
                  </button>
                )}
                {confirming === m.id ? (
                  <>
                    <button type="button" disabled={pending} className="font-medium text-red-600 hover:underline" onClick={() => run(() => removeTeammate(m.id))}>
                      Yes, remove
                    </button>
                    <button type="button" className="text-slate-500 hover:underline" onClick={() => setConfirming(null)}>Cancel</button>
                  </>
                ) : (
                  <button type="button" className="text-slate-500 hover:text-red-600 hover:underline" onClick={() => setConfirming(m.id)}>
                    Remove
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>

      {canManage ? (
        <form ref={formRef} className="flex flex-wrap items-end gap-2" action={(fd) => run(() => inviteTeammate(fd))}>
          <div className="min-w-48 flex-1">
            <label className="label" htmlFor="invite-email">Email</label>
            <input id="invite-email" name="email" type="email" required placeholder={brand.exampleEmail} className="input" />
          </div>
          <div className="min-w-40 flex-1">
            <label className="label" htmlFor="invite-name">Name (optional)</label>
            <input id="invite-name" name="name" className="input" />
          </div>
          <button className="btn-primary" disabled={pending}>{pending ? "Sending…" : "Invite"}</button>
        </form>
      ) : (
        <p className="text-sm text-slate-500">Only admins can add or remove people.</p>
      )}
      {msg && <p className={msg.ok ? "text-sm text-brand-700" : "text-sm text-red-600"}>{msg.text}</p>}
    </div>
  );
}

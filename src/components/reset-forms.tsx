"use client";

import { useState, useTransition } from "react";
import { requestPasswordReset, resetPassword } from "@/lib/profile-actions";

type Msg = { ok: boolean; text: string } | null;

function Note({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return <p className={`rounded p-2 text-sm ${msg.ok ? "bg-brand-50 text-brand-700" : "bg-red-50 text-red-700"}`}>{msg.text}</p>;
}

/** Ask for a reset link by email. Used on /reset and in Settings > Profile. */
export function RequestResetForm({ email = "", compact = false }: { email?: string; compact?: boolean }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3"
      action={(form) =>
        start(async () => {
          const r = await requestPasswordReset(form);
          setMsg(r.ok ? { ok: true, text: r.message ?? "Sent." } : { ok: false, text: r.error });
        })
      }
    >
      {compact ? (
        <input type="hidden" name="email" value={email} />
      ) : (
        <div>
          <label className="label" htmlFor="rs-email">Your CRM email</label>
          <input id="rs-email" name="email" type="email" autoComplete="email" defaultValue={email} required className="input" />
        </div>
      )}
      <button className={compact ? "btn-secondary" : "btn-primary w-full"} disabled={pending}>
        {pending ? "Sending…" : "Email me a reset link"}
      </button>
      <Note msg={msg} />
    </form>
  );
}

/** Choose a new password from an emailed link. */
export function NewPasswordForm({ token }: { token: string }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  if (done)
    return (
      <div className="space-y-3">
        <Note msg={msg} />
        <a href="/signin" className="btn-primary block w-full text-center">Go to sign in</a>
      </div>
    );
  return (
    <form
      className="space-y-3"
      action={(form) =>
        start(async () => {
          const r = await resetPassword(form);
          if (r.ok) {
            setDone(true);
            setMsg({ ok: true, text: `Password saved. Sign in with ${r.message} and your new password.` });
          } else setMsg({ ok: false, text: r.error });
        })
      }
    >
      <input type="hidden" name="token" value={token} />
      <div>
        <label className="label" htmlFor="np-password">New password</label>
        <input id="np-password" name="password" type="password" autoComplete="new-password" minLength={8} required className="input" />
        <p className="mt-1 text-xs text-slate-500">At least 8 characters.</p>
      </div>
      <div>
        <label className="label" htmlFor="np-confirm">Type it again</label>
        <input id="np-confirm" name="confirm" type="password" autoComplete="new-password" minLength={8} required className="input" />
      </div>
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Saving…" : "Save password"}</button>
      <Note msg={msg} />
    </form>
  );
}

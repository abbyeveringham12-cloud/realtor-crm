"use client";

import { useEffect, useState } from "react";
import { RichHtml } from "./rich-text";

/** The message, shown so it can't easily be copied, printed or saved (like Gmail's confidential mode). */
export function ConfidentialView({ sender, subject, html, expires }: { sender: string; subject: string; html: string; expires: string }) {
  useEffect(() => {
    const block = (e: Event) => e.preventDefault();
    const keys = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && ["c", "x", "p", "s", "a"].includes(e.key.toLowerCase())) e.preventDefault();
    };
    for (const ev of ["copy", "cut", "contextmenu", "dragstart"]) document.addEventListener(ev, block);
    document.addEventListener("keydown", keys);
    return () => {
      for (const ev of ["copy", "cut", "contextmenu", "dragstart"]) document.removeEventListener(ev, block);
      document.removeEventListener("keydown", keys);
    };
  }, []);
  return (
    <div className="confidential mx-auto max-w-3xl px-4 py-8">
      <div className="card p-6 sm:p-8">
        <h1 className="text-xl font-semibold text-slate-900">{subject}</h1>
        <p className="mt-1 text-sm text-slate-500">From {sender}</p>
        <RichHtml html={html} className="email-html mt-6 text-sm text-slate-800" />
      </div>
      <p className="mt-4 text-center text-xs text-slate-500">
        🔒 Confidential: this message expires on {expires}. Copying, printing and downloading are turned off.
      </p>
    </div>
  );
}

/** Ask for the passcode texted to the recipient before showing the message. */
export function PasscodeGate({ token, sender, phone }: { token: string; sender: string; phone: string }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const call = async (body: object) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/c/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = (await r.json()) as { ok?: boolean; error?: string };
      if (!r.ok) throw new Error(j.error ?? "Something went wrong");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <div className="card space-y-4 p-8 text-center">
        <h1 className="text-lg font-semibold text-brand-700">{sender} sent you a confidential email</h1>
        {!sent ? (
          <>
            <p className="text-sm text-slate-600">To keep it private, we&apos;ll text a passcode to your phone ending {phone}.</p>
            <button type="button" disabled={busy} onClick={async () => (await call({ action: "send" })) && setSent(true)} className="btn-primary rounded-full px-6">
              {busy ? "Sending…" : "Send passcode"}
            </button>
          </>
        ) : (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await call({ action: "verify", code })) window.location.reload();
            }}
          >
            <p className="text-sm text-slate-600">Enter the 6-digit code we texted to {phone}.</p>
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus className="input text-center text-lg tracking-[0.4em]" placeholder="••••••" />
            <button type="submit" disabled={busy || code.replace(/\D/g, "").length !== 6} className="btn-primary w-full rounded-full">
              {busy ? "Checking…" : "View email"}
            </button>
            <button type="button" disabled={busy} onClick={() => call({ action: "send" })} className="text-xs text-brand-700 hover:underline">
              Send a new code
            </button>
          </form>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}

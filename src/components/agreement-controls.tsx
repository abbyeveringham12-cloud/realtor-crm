"use client";

import { brand } from "@brand";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { closeAgreement, correctSigner, resendAgreement, resendSigningLink } from "@/lib/agreement-actions";

export function ResendButton({ signerId }: { signerId: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await resendSigningLink(signerId);
            setMsg(r.ok ? "Sent a new link" : r.error);
          })
        }
        className="text-xs font-medium text-brand-700 hover:underline disabled:opacity-50"
      >
        {pending ? "Sending…" : "Send reminder"}
      </button>
      {msg && <span className="text-xs text-slate-500">{msg}</span>}
    </span>
  );
}

type Dialog = null | "resend" | "cancelled" | "voided";

/** Resend, Cancel and Void for an agreement that's still out for signature. */
export function AgreementActions({ agreementId, status, waitingNames }: { agreementId: string; status: string; waitingNames: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<Dialog>(null);
  const [reason, setReason] = useState("");
  const [correct, setCorrect] = useState(true);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const show = (d: Dialog) => {
    setOpen(d);
    setReason("");
    setError(null);
    setDone(null);
  };

  const run = () =>
    start(async () => {
      setError(null);
      if (open === "resend") {
        const r = await resendAgreement(agreementId);
        if (!r.ok) return setError(r.error);
        setOpen(null);
        setDone(status === "review" ? "We re-sent your review and sign email." : `Sent a fresh link to ${r.count === 1 ? "1 person" : `${r.count} people`}.`);
        router.refresh();
        return;
      }
      if (open === "cancelled" || open === "voided") {
        const r = await closeAgreement(agreementId, open, reason, { correct: open === "voided" && correct });
        if (!r.ok) return setError(r.error);
        setOpen(null);
        if (r.draftId) router.push(`/agreements/new?draft=${r.draftId}`);
        else router.refresh();
      }
    });

  const resendTo = status === "review" ? `you (to review and sign for ${brand.name} first)` : waitingNames.join(", ") || "nobody";

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        <button type="button" onClick={() => show("resend")} className="btn-secondary rounded-full px-2 text-sm">Resend</button>
        <button type="button" onClick={() => show("cancelled")} className="btn-secondary rounded-full px-2 text-sm">Cancel</button>
        <button type="button" onClick={() => show("voided")} className="btn-danger rounded-full border border-red-200 px-2 text-sm">Void</button>
      </div>
      {done && <p className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">{done}</p>}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => !pending && setOpen(null)}>
          <div className="card w-full max-w-md space-y-3 p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            {open === "resend" ? (
              <>
                <h2 className="text-lg font-semibold">Resend agreement</h2>
                <p className="text-sm text-slate-600">
                  A fresh signing link goes to <b>{resendTo}</b>. Anyone who already signed isn&apos;t emailed. Older links stop working.
                </p>
              </>
            ) : (
              <>
                <h2 className="text-lg font-semibold">{open === "cancelled" ? "Cancel agreement" : "Void agreement"}</h2>
                <p className="text-sm text-slate-600">
                  {open === "cancelled"
                    ? "Use this when you're no longer going ahead. "
                    : "Use this when something in this version is wrong. "}
                  The signing links stop working right away, and everyone who was sent a link gets an email saying it was {open}. You&apos;re copied.
                </p>
                <label className="block text-sm font-medium">
                  Reason {open === "cancelled" ? "(optional)" : "(shown to the signers)"}
                  <textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={3}
                    maxLength={1000}
                    placeholder={open === "cancelled" ? "e.g. The client decided not to go ahead" : "e.g. The fee was wrong"}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                  />
                </label>
                {open === "voided" && (
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" checked={correct} onChange={(e) => setCorrect(e.target.checked)} className="mt-1" />
                    <span>Start a corrected copy right away (opens as a draft with everything filled in, ready to fix and send)</span>
                  </label>
                )}
              </>
            )}
            {error && <p className="rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" disabled={pending} onClick={() => setOpen(null)} className="btn-secondary rounded-full px-4">
                Back
              </button>
              <button type="button" disabled={pending} onClick={run} className={`${open === "resend" ? "btn-primary" : "btn bg-red-600 text-white hover:bg-red-700"} rounded-full px-4 disabled:opacity-50`}>
                {pending ? "Working…" : open === "resend" ? "Resend" : open === "cancelled" ? "Cancel agreement" : "Void agreement"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Fix a signer's name or email (before they sign) without voiding the agreement. */
export function CorrectSignerButton({ signerId, name, email, partyName }: { signerId: string; name: string; email: string; partyName?: string | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [n, setN] = useState(name);
  const [e, setE] = useState(email);
  const [company, setCompany] = useState(!!partyName);
  const [party, setParty] = useState(partyName ?? "");
  const [updateText, setUpdateText] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!editing)
    return (
      <span className="inline-flex items-center gap-2">
        <button type="button" onClick={() => setEditing(true)} className="text-xs font-medium text-brand-700 hover:underline">
          Correct
        </button>
        {note && <span className="text-xs text-slate-500">{note}</span>}
      </span>
    );
  return (
    <div className="mt-1 space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-2">
      {company && (
        <input value={party} onChange={(x) => setParty(x.target.value)} placeholder="Name on the agreement, e.g. 1234567 Alberta Ltd." className="w-full rounded border border-slate-300 px-2 py-1 text-sm" />
      )}
      <input value={n} onChange={(x) => setN(x.target.value)} placeholder={company ? "Person signing (signing authority)" : "Full name"} className="w-full rounded border border-slate-300 px-2 py-1 text-sm" />
      <input value={e} onChange={(x) => setE(x.target.value)} placeholder="Email" type="email" className="w-full rounded border border-slate-300 px-2 py-1 text-sm" />
      <label className="flex items-center gap-1.5 text-xs text-slate-600">
        <input type="checkbox" checked={company} onChange={(x) => setCompany(x.target.checked)} />
        Signing for a company (name on the agreement is different)
      </label>
      <label className="flex items-center gap-1.5 text-xs text-slate-600">
        <input type="checkbox" checked={updateText} onChange={(x) => setUpdateText(x.target.checked)} />
        Also change the name at the top of the agreement
      </label>
      <p className="text-[11px] text-slate-500">A new email address gets a new link (the old one stops working).</p>
      {error && <p className="text-xs text-rose-700">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await correctSigner({ signerId, name: n, email: e, partyName: company ? party : "", updateText });
              if (!r.ok) return setError(r.error);
              setError(null);
              setNote(updateText ? (r.textChanged ? `Updated the name in the agreement (${r.textChanged} place${r.textChanged === 1 ? "" : "s"}).` : "Couldn't find the old name in the agreement text, so only the signature line changed.") : null);
              setEditing(false);
              router.refresh();
            })
          }
          className="btn-primary rounded-full px-3 py-1 text-xs disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setEditing(false)} className="text-xs text-slate-600 hover:underline">
          Back
        </button>
      </div>
    </div>
  );
}

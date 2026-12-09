"use client";

import { orCallUs, questionsLine } from "@/lib/brand-text";
import { brand } from "@brand";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";

type State = "open" | "signed" | "declined" | "closed";

/**
 * Signature pad (draw or type), consent, and Sign / Decline. Used on the public signing page (signers,
 * by token) and in the CRM, where the sender signs for the company first (manager: no decline).
 */
export function SignAgreement({
  token,
  signerName,
  signerEmail,
  state: initial,
  completed: initialCompleted,
  manager,
}: {
  token: string;
  signerName: string;
  signerEmail: string;
  state: State;
  completed: boolean;
  /** Signing for the company in the CRM: posts to the agreement, and the other signers are emailed after. */
  manager?: { agreementId: string };
}) {
  const [state, setState] = useState<State>(initial);
  const [completed, setCompleted] = useState(initialCompleted);
  const [mode, setMode] = useState<"draw" | "type">("draw");
  const [name, setName] = useState(signerName);
  const [consent, setConsent] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);

  // Drawing pad: sized for the screen's pixel density so lines stay sharp.
  useEffect(() => {
    const c = canvas.current;
    if (!c || mode !== "draw" || state !== "open") return;
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    const rect = c.getBoundingClientRect();
    c.width = rect.width * ratio;
    c.height = rect.height * ratio;
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = brand.colors.dark;
    let last: { x: number; y: number } | null = null;
    const pos = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const down = (e: PointerEvent) => {
      e.preventDefault();
      c.setPointerCapture(e.pointerId);
      last = pos(e);
      ctx.beginPath();
      ctx.arc(last.x, last.y, 1.1, 0, Math.PI * 2);
      ctx.fillStyle = brand.colors.dark;
      ctx.fill();
      setDrawn(true);
    };
    const move = (e: PointerEvent) => {
      if (!last) return;
      const p = pos(e);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last = p;
    };
    const up = () => {
      last = null;
    };
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    return () => {
      c.removeEventListener("pointerdown", down);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", up);
      c.removeEventListener("pointercancel", up);
    };
  }, [mode, state]);

  const clear = () => {
    const c = canvas.current;
    if (!c) return;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    setDrawn(false);
  };

  /** The typed name in a handwriting font, as a PNG like the drawn one. */
  const typedPng = async () => {
    const font = '600 64px "Dancing Script"';
    await document.fonts.load(font).catch(() => null);
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d")!;
    ctx.font = font;
    const w = Math.min(1400, Math.ceil(ctx.measureText(name.trim()).width) + 40);
    c.width = w;
    c.height = 110;
    ctx.font = font;
    ctx.fillStyle = brand.colors.dark;
    ctx.textBaseline = "middle";
    ctx.fillText(name.trim(), 20, 58);
    return c.toDataURL("image/png");
  };

  const post = async (payload: object) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(manager ? `/api/agreements/${manager.agreementId}/manager-sign` : `/api/sign/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; completed?: boolean; declined?: boolean };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Something went wrong. Please try again.");
      return json;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const sign = async () => {
    if (name.trim().length < 2) return setError("Type your full name.");
    if (mode === "draw" && !drawn) return setError("Draw your signature in the box, or switch to Type.");
    if (!consent) return setError("Please tick the box to agree to sign electronically.");
    const signature = mode === "draw" ? canvas.current!.toDataURL("image/png") : await typedPng();
    const json = await post({ action: "sign", name: name.trim(), kind: mode === "draw" ? "drawn" : "typed", signature, consent: true });
    if (json) {
      setState("signed");
      setCompleted(!!json.completed);
      window.scrollTo?.({ top: document.body.scrollHeight });
    }
  };

  const decline = async () => {
    const json = await post({ action: "decline", reason });
    if (json) setState("declined");
  };

  if (state !== "open") {
    return (
      <div className="card mt-6 p-6 text-center">
        {state === "signed" && manager ? (
          <>
            <div className="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-emerald-50 text-2xl text-emerald-600">✓</div>
            <h2 className="text-lg font-semibold text-brand-700">Signed for {brand.name}</h2>
            <p className="mt-1 text-sm text-slate-600">The signers have been emailed their own signing links. You&apos;ll get an email as each one opens it.</p>
            <a href={`/agreements/${manager.agreementId}`} className="btn-primary mt-4 inline-block rounded-full px-5">
              Back to the agreement
            </a>
          </>
        ) : state === "signed" ? (
          <>
            <div className="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-emerald-50 text-2xl text-emerald-600">✓</div>
            <h2 className="text-lg font-semibold text-brand-700">Thank you, you&apos;ve signed</h2>
            <p className="mt-1 text-sm text-slate-600">
              {completed ? "Everyone has signed. A copy of the signed agreement has been emailed to you." : "We'll email you the signed copy once everyone has signed."}
            </p>
            <a href={`/api/sign/${token}/pdf`} target="_blank" rel="noreferrer" className="btn-primary mt-4 inline-block rounded-full px-5">
              {completed ? "Download signed PDF" : "View PDF"}
            </a>
          </>
        ) : state === "declined" ? (
          <>
            <h2 className="text-lg font-semibold text-brand-700">You declined to sign</h2>
            <p className="mt-1 text-sm text-slate-600">We&apos;ve let {brand.name} know. They&apos;ll be in touch{orCallUs ? `, or call ${brand.phone}` : ""}.</p>
          </>
        ) : (
          <h2 className="text-lg font-semibold text-brand-700">This agreement is closed</h2>
        )}
      </div>
    );
  }

  return (
    <div className="card mt-6 p-5 sm:p-6">
      <h2 className="text-lg font-semibold text-brand-700">{manager ? `Sign for ${brand.legalName}` : "Sign the agreement"}</h2>
      <p className="text-sm text-slate-500">{manager ? `Signing as Authorized Agent (${signerEmail}). The signers are emailed right after you sign.` : `Signing as ${signerEmail}`}</p>
      <label className="mt-4 block text-sm font-medium">
        Full legal name
        <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-brand-500" autoComplete="name" />
      </label>
      <div className="mt-4 flex gap-1 rounded-full border border-slate-300 p-0.5 text-sm sm:w-fit">
        {(["draw", "type"] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMode(m)} className={clsx("flex-1 rounded-full px-4 py-1.5", mode === m ? "bg-brand-navy text-white" : "text-slate-600")}>
            {m === "draw" ? "Draw signature" : "Type signature"}
          </button>
        ))}
      </div>
      {mode === "draw" ? (
        <div className="mt-3">
          <div className="relative rounded-xl border-2 border-dashed border-brand-200 bg-white">
            <canvas ref={canvas} className="block h-40 w-full touch-none cursor-crosshair" aria-label="Signature pad" />
            {!drawn && <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">Sign here with your finger or mouse</p>}
            <div className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-slate-300" />
          </div>
          <button type="button" onClick={clear} className="mt-1 text-xs text-brand-600 hover:underline">Clear</button>
        </div>
      ) : (
        <div className="mt-3 flex h-40 items-center overflow-hidden rounded-xl border-2 border-dashed border-brand-200 bg-white px-6">
          <span style={{ fontFamily: '"Dancing Script", cursive', fontWeight: 600 }} className="truncate text-5xl text-brand-navy">{name || "Your name"}</span>
        </div>
      )}
      <label className="mt-4 flex items-start gap-2 text-sm">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-4 accent-brand-600" />
        <span>I have read the agreement. I agree to do business electronically, and that my electronic signature is as valid as my handwritten signature.</span>
      </label>
      {error && <p className="mt-3 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}
      <button type="button" onClick={sign} disabled={busy} className="btn-primary mt-4 w-full rounded-full py-3 text-base disabled:opacity-60">
        {busy ? "Signing…" : manager ? "Sign and send to the signers" : "Sign agreement"}
      </button>
      {manager ? (
        <p className="mt-4 text-center text-sm text-slate-500">Something wrong? Go back to the agreement and void it, then send a corrected one.</p>
      ) : (
      <div className="mt-4 text-center text-sm">
        {declining ? (
          <div className="space-y-2 text-left">
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`Optional: tell ${brand.name} why`} className="w-full rounded-lg border border-slate-300 p-2 text-sm" rows={3} />
            <div className="flex gap-2">
              <button type="button" onClick={decline} disabled={busy} className="btn-danger">Decline to sign</button>
              <button type="button" onClick={() => setDeclining(false)} className="text-slate-600">Cancel</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setDeclining(true)} className="text-slate-500 hover:underline">Decline to sign</button>
        )}
      </div>
      )}
    </div>
  );
}

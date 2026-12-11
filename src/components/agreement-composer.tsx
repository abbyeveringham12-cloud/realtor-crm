"use client";

import { APP_TIME_ZONE } from "@/lib/format";
import { brand, terms } from "@brand";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { RichText } from "@/components/rich-text";
import { deleteAgreementDraft, saveAgreementDraft, sendAgreement } from "@/lib/agreement-actions";
import { AGREEMENT_FIELDS, type AgreementFieldValues, fillAgreement, joinNames, unfilledFields } from "@/lib/agreement-fields";

type Template = { id: string; name: string; body: string };
type Signer = { name: string; email: string };
/** A person on the agreement: needs to sign (in order, when signing order is on) or just receives a copy. */
type Recipient = Signer & { role: "sign" | "copy"; order: number; /** Name on the agreement when it's not the person signing (e.g. a company). */ partyName?: string; company?: boolean };
export type AgreementOptions = { signingOrder: boolean; reminderDays: number | null; expireDays: number | null };

const REMINDER_CHOICES = [null, 1, 2, 3, 5, 7] as const;
const EXPIRY_CHOICES = [null, 7, 14, 30, 60, 90, 120] as const;

/** Fill in an agreement template for one owner, edit the wording, then send it for e-signature. */
export function AgreementComposer(props: {
  templates: Template[];
  initialTemplateId: string | null;
  dealId: string | null;
  dealName: string | null;
  contactId: string | null;
  contactName: string | null;
  senderName: string;
  gmailConnected: boolean;
  initialSigners: Signer[];
  /** Reopened draft: each person with their role and order, and the options. */
  initialRecipients?: Recipient[];
  initialOptions?: AgreementOptions;
  initialFields: AgreementFieldValues;
  /** Reopening a saved draft: its id and what was saved. */
  draft?: { id: string; title: string; subject: string; message: string; doc: string } | null;
}) {
  const router = useRouter();
  const [templateId, setTemplateId] = useState(props.initialTemplateId);
  const template = props.templates.find((t) => t.id === templateId) ?? null;
  const [recipients, setRecipients] = useState<Recipient[]>(
    props.initialRecipients?.length ? props.initialRecipients : props.initialSigners.map((s, i) => ({ ...s, role: "sign" as const, order: i + 1 })),
  );
  const [options, setOptions] = useState<AgreementOptions>(props.initialOptions ?? { signingOrder: false, reminderDays: 3, expireDays: 30 });
  const signerRows = recipients.filter((r) => r.role === "sign");
  /** Who's named at the top of the agreement: the company when set, else the person. */
  const partyOf = (r: Recipient) => (r.company && r.partyName?.trim() ? r.partyName.trim() : r.name);
  const signers: Signer[] = signerRows.map((r) => ({ name: partyOf(r), email: r.email }));
  const setRecipient = (i: number, patch: Partial<Recipient>) => setRecipients(recipients.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const payload = () => ({
    signers: signerRows.map((r) => ({ name: r.name.trim(), email: r.email.trim(), order: r.order, partyName: r.company ? (r.partyName ?? "").trim() : "" })),
    ccRecipients: recipients.filter((r) => r.role === "copy" && r.email.trim()).map((r) => ({ name: r.name.trim(), email: r.email.trim() })),
    ...options,
  });
  const [fields, setFields] = useState<AgreementFieldValues>(props.initialFields);
  const [draftId, setDraftId] = useState<string | null>(props.draft?.id ?? null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [title, setTitle] = useState(props.draft?.title ?? template?.name ?? terms.agreementName);
  const [subject, setSubject] = useState(props.draft?.subject ?? `Please sign: ${brand.name} ${template?.name ?? terms.agreementName}`);
  const [message, setMessage] = useState(props.draft?.message ?? terms.agreementIntro);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [edited, setEdited] = useState(!!props.draft);

  const values = (f: AgreementFieldValues, s: Signer[]): AgreementFieldValues => ({
    ...f,
    client_names: joinNames(s.map((x) => x.name)),
    client_email: f.client_email || s[0]?.email || "",
  });
  const fill = (t: Template | null, f = fields, s = signers) => (t ? fillAgreement(t.body, values(f, s)) : "");
  const [doc, setDoc] = useState(() => props.draft?.doc ?? fill(template));
  const [editorKey, setEditorKey] = useState(0);
  const left = useMemo(() => unfilledFields(doc), [doc]);
  const blanks = (doc.match(/_{10,}/g) ?? []).length;

  const refill = (t = template, f = fields, s = signers) => {
    if (edited && !confirm("Fill the fields in again? This replaces the edits you made to the text below.")) return;
    setDoc(fill(t, f, s));
    setEditorKey((k) => k + 1);
    setEdited(false);
  };

  const setField = (key: keyof AgreementFieldValues, value: string) => {
    setFields((f) => ({ ...f, [key]: value }));
  };

  const send = async () => {
    setError(null);
    if (!props.gmailConnected) return setError("Connect Gmail in Settings first, so the agreement is emailed from your address.");
    if (blanks && !confirm(`The agreement still has ${blanks} blank line${blanks === 1 ? "" : "s"} (____). Send it anyway?`)) return;
    setBusy(true);
    const res = await sendAgreement({
      templateId,
      dealId: props.dealId,
      contactId: props.contactId,
      title,
      bodyHtml: doc,
      fields: Object.fromEntries(Object.entries(values(fields, signers)).map(([k, v]) => [k, v ?? ""])),
      ...payload(),
      subject,
      message,
      draftId,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    router.push(`/agreements/${res.id}?sent=1`);
  };

  /** Keep it as a draft to finish later; nobody is emailed. */
  const save = async () => {
    setError(null);
    setBusy(true);
    const res = await saveAgreementDraft({
      templateId,
      dealId: props.dealId,
      contactId: props.contactId,
      title,
      bodyHtml: doc,
      fields: Object.fromEntries(Object.entries(values(fields, signers)).map(([k, v]) => [k, v ?? ""])),
      ...payload(),
      subject,
      message,
      draftId,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setDraftId(res.id);
    setSavedAt(new Date().toLocaleTimeString("en-CA", { timeZone: APP_TIME_ZONE, hour: "numeric", minute: "2-digit" }));
    window.history.replaceState(null, "", `/agreements/new?draft=${res.id}`);
  };

  const discard = async () => {
    if (!draftId || !confirm("Delete this draft?")) return;
    setBusy(true);
    const res = await deleteAgreementDraft(draftId);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    router.push(props.dealId ? `/deals/${props.dealId}` : props.contactId ? `/contacts/${props.contactId}` : "/agreements");
  };

  return (
    <div className="mx-auto max-w-[1300px] p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Link href={props.dealId ? `/deals/${props.dealId}` : props.contactId ? `/contacts/${props.contactId}` : "/agreements"} className="text-sm text-brand-700 hover:underline">
          ← {props.dealName ?? props.contactName ?? "Agreements"}
        </Link>
        <h1 className="text-lg font-semibold">Send agreement</h1>
        {draftId && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">Draft{savedAt ? `, saved ${savedAt}` : ""}</span>}
      </div>
      <div className="grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <section className="card space-y-3 p-4">
            <label className="block text-sm font-medium">
              Template
              <select
                value={templateId ?? ""}
                onChange={(e) => {
                  const t = props.templates.find((x) => x.id === e.target.value) ?? null;
                  setTemplateId(t?.id ?? null);
                  if (t) {
                    setTitle(t.name);
                    setSubject(`Please sign: ${brand.name} ${t.name}`);
                  }
                  refill(t);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
              >
                {props.templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
            <Link href="/agreements/templates" className="block text-xs text-brand-700 hover:underline">Edit templates ↗</Link>
            <label className="block text-sm font-medium">
              Agreement title
              <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
            </label>
          </section>

          <section className="card space-y-2 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Recipients</h2>
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <input type="checkbox" checked={options.signingOrder} onChange={(e) => setOptions({ ...options, signingOrder: e.target.checked })} />
                Set signing order
              </label>
            </div>
            {recipients.map((r, i) => (
              <div key={i} className="space-y-1 rounded-lg border border-slate-200 p-2">
                <div className="flex items-center gap-2 text-xs">
                  {options.signingOrder && r.role === "sign" && (
                    <label className="flex items-center gap-1 text-slate-500" title="Who signs when. People with the same number get their links at the same time.">
                      Order
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={r.order}
                        onChange={(e) => setRecipient(i, { order: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })}
                        className="w-12 rounded border border-slate-300 px-1.5 py-0.5 text-center text-sm"
                      />
                    </label>
                  )}
                  <select
                    value={r.role}
                    onChange={(e) => setRecipient(i, { role: e.target.value as Recipient["role"] })}
                    className="rounded border border-slate-300 px-1.5 py-0.5 text-xs font-medium"
                  >
                    <option value="sign">Needs to sign</option>
                    <option value="copy">Receives a copy</option>
                  </select>
                  {recipients.length > 1 && (
                    <button type="button" onClick={() => setRecipients(recipients.filter((_, j) => j !== i))} className="ml-auto text-rose-600 hover:underline">Remove</button>
                  )}
                </div>
                {r.role === "sign" && r.company && <p className="text-[11px] font-medium text-slate-500">Name on the agreement</p>}
                {r.role === "sign" && r.company && (
                  <input
                    value={r.partyName ?? ""}
                    onChange={(e) => setRecipient(i, { partyName: e.target.value })}
                    placeholder="Name on the agreement, e.g. 1234567 Alberta Ltd."
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                )}
                {r.role === "sign" && r.company && <p className="text-[11px] font-medium text-slate-500">Person signing (signing authority)</p>}
                <input value={r.name} onChange={(e) => setRecipient(i, { name: e.target.value })} placeholder={r.role === "sign" && r.company ? "Person signing (signing authority)" : "Full name"} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
                <input value={r.email} onChange={(e) => setRecipient(i, { email: e.target.value })} placeholder="Email" type="email" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
                {r.role === "sign" && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <input type="checkbox" checked={!!r.company} onChange={(e) => setRecipient(i, { company: e.target.checked })} />
                    Signing for a company (name on the agreement is different)
                  </label>
                )}
              </div>
            ))}
            <div className="flex flex-wrap gap-4">
              {signers.length < 10 && (
                <button
                  type="button"
                  onClick={() => setRecipients([...recipients, { name: "", email: "", role: "sign", order: Math.max(0, ...recipients.filter((x) => x.role === "sign").map((x) => x.order)) + 1 }])}
                  className="text-sm font-medium text-brand-700 hover:underline"
                >
                  + Add signer
                </button>
              )}
              <button type="button" onClick={() => setRecipients([...recipients, { name: "", email: "", role: "copy", order: 1 }])} className="text-sm font-medium text-brand-700 hover:underline">
                + Add copy recipient
              </button>
            </div>
            <p className="rounded-lg bg-brand-50 p-2 text-xs text-brand-700">
              You get it first: we email you a link to review and sign for {brand.legalName} as <b>{props.senderName}</b>. Then the {terms.customers} get their links
              {options.signingOrder ? " in the order set above, each after the one before signs" : " all at once"}. People receiving a copy get the signed PDF when everyone has signed.
            </p>
          </section>

          <section className="card space-y-2 p-4">
            <h2 className="text-sm font-semibold">Reminders and expiry</h2>
            <label className="flex items-center justify-between gap-2 text-sm">
              Remind signers who haven&apos;t signed
              <select
                value={options.reminderDays ?? ""}
                onChange={(e) => setOptions({ ...options, reminderDays: e.target.value ? Number(e.target.value) : null })}
                className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
              >
                {REMINDER_CHOICES.map((d) => (
                  <option key={d ?? "off"} value={d ?? ""}>{d ? `Every ${d} day${d === 1 ? "" : "s"}` : "Never"}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center justify-between gap-2 text-sm">
              Signing links expire
              <select
                value={options.expireDays ?? ""}
                onChange={(e) => setOptions({ ...options, expireDays: e.target.value ? Number(e.target.value) : null })}
                className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
              >
                {EXPIRY_CHOICES.map((d) => (
                  <option key={d ?? "never"} value={d ?? ""}>{d ? `After ${d} days` : "Never"}</option>
                ))}
              </select>
            </label>
            <p className="text-xs text-slate-500">Counted from when the signers are emailed. When it expires, everyone is told and the links stop working.</p>
          </section>

          <section className="card space-y-2 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Fields</h2>
              <button type="button" onClick={() => refill()} className="btn-secondary rounded-full px-3 py-1 text-xs">Fill in fields</button>
            </div>
            <p className="text-xs text-slate-500">Change these, then click Fill in fields to put them into the agreement.</p>
            {AGREEMENT_FIELDS.filter((f) => f.key !== "client_names").map((f) => (
              <label key={f.key} className="block text-xs font-medium text-slate-600">
                {f.label}
                {f.hint && <span className="font-normal text-slate-400"> · {f.hint}</span>}
                {f.multiline ? (
                  <textarea value={fields[f.key] ?? ""} onChange={(e) => setField(f.key, e.target.value)} rows={2} className="mt-0.5 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-normal text-slate-900" />
                ) : (
                  <input value={fields[f.key] ?? ""} onChange={(e) => setField(f.key, e.target.value)} className="mt-0.5 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-normal text-slate-900" />
                )}
              </label>
            ))}
          </section>

          <section className="card space-y-2 p-4">
            <h2 className="text-sm font-semibold">Email</h2>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            <p className="text-xs text-slate-500">Each signer gets their own private “Review and sign” link from your Gmail, right after you sign.</p>
          </section>
        </aside>

        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2 text-sm text-brand-700">
            <span>Edit the wording right here. Changes only apply to this agreement, not the template.</span>
            {blanks > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">{blanks} blank{blanks === 1 ? "" : "s"} left</span>}
            {left.length > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Unfilled: {left.map((k) => `{${k}}`).join(", ")}</span>}
          </div>
          <div className="card p-6 sm:px-12 sm:py-10">
            <RichText
              key={editorKey}
              name="bodyHtml"
              initialHtml={doc}
              minHeight={600}
              className="agreement-doc"
              onChange={(html) => {
                setDoc(html);
                setEdited(true);
              }}
            />
            <div className="mt-6 grid gap-4 border-t border-slate-200 pt-4 text-sm text-slate-500 sm:grid-cols-2">
              {signerRows.map((r, i) => (
                <div key={i}>
                  <p className="text-xs font-bold uppercase tracking-wide text-brand-600">{terms.signerRole} signs here</p>
                  {r.company && r.partyName?.trim() ? (
                    <>
                      <p className="font-semibold text-slate-700">{r.partyName}</p>
                      <p>Per: {r.name || "—"}, Authorized Signatory</p>
                    </>
                  ) : (
                    <p>{r.name || "—"}</p>
                  )}
                </div>
              ))}
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-brand-600">{terms.companyRole} · {brand.legalName}</p>
                <p>{props.senderName}, signs first</p>
              </div>
            </div>
          </div>
          {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {draftId && (
              <button type="button" onClick={discard} disabled={busy} className="mr-auto text-sm text-rose-600 hover:underline disabled:opacity-60">
                Delete draft
              </button>
            )}
            <span className="text-sm text-slate-500">
              You sign first, then {signers.length === 1 ? "1 signer gets" : `${signers.length} signers get`} a signing link
            </span>
            <button type="button" onClick={save} disabled={busy} className="btn-secondary rounded-full px-6 py-2 disabled:opacity-60">
              Save draft
            </button>
            <button type="button" onClick={send} disabled={busy} className="btn-primary rounded-full px-6 py-2 disabled:opacity-60">
              {busy ? "Sending…" : "Send to me to sign first"}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

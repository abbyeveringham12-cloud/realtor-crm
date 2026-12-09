"use client";

import { brand } from "@brand";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { deleteTemplate, resolveTemplateRecipients, saveTemplate, sendTemplateToAddress, sendTemplateToContact, type ResolvedRecipients } from "@/lib/actions";
import { TYPED_PREFIX } from "@/lib/groups";
import type { ContactGroup, GroupOption } from "@/lib/groups";
import { fillMergeFields, MERGE_FIELDS } from "@/lib/merge-fields";
import { isTyped, RecipientPicker, type PickedContact, type PickedStage } from "./recipient-picker";
import { BottomIcons, DriveButton, EmojiButton, FormatBar, FormattingToggle, Icon, MeetingButton, PhotoButton, SendButton, ToolIcon, whenLabel } from "./email-toolbar";
import { type EditorApi, RichHtml, RichText } from "./rich-text";

const SAMPLE = {
  first_name: "Sarah",
  last_name: "Lee",
  full_name: "Sarah Lee",
  email: "sarah@example.com",
  phone: "(555) 555-0123",
  city: "Springfield",
  deal_name: "Sarah Lee - New deal",
  my_first_name: "Alex",
  my_name: "Alex Morgan",
};

/** Create or edit one template, with buttons to drop in merge fields. */
export function TemplateEditor({
  kind,
  template,
  initialRecipients,
  groupOptions,
}: {
  kind: "email" | "sms";
  template: { id: string; name: string; subject: string | null; body: string; cc?: string[] } | null;
  initialRecipients?: { contacts: PickedContact[]; groups: ContactGroup[]; stages: PickedStage[] };
  groupOptions?: GroupOption[];
}) {
  const router = useRouter();
  const [name, setName] = useState(template?.name ?? "");
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [body, setBody] = useState(template?.body ?? "");
  const [cc, setCc] = useState((template?.cc ?? []).join(", "));
  const [toContacts, setToContacts] = useState<PickedContact[]>(initialRecipients?.contacts ?? []);
  const [toGroups, setToGroups] = useState<ContactGroup[]>(initialRecipients?.groups ?? []);
  const [toStages, setToStages] = useState<PickedStage[]>(initialRecipients?.stages ?? []);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const lastFocus = useRef<"subject" | "body">("body");
  const subjectRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const editorWrap = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorApi>(null);
  const [formatting, setFormatting] = useState(true);
  const [toolError, setToolError] = useState<string | null>(null);
  const insert = (html: string) => editor.current?.insertHtml(html);

  const insertField = (key: string) => {
    const token = `{${key}}`;
    const intoInput = (el: HTMLInputElement | HTMLTextAreaElement, set: (v: string) => void) => {
      const s = el.selectionStart ?? el.value.length;
      const e = el.selectionEnd ?? s;
      const v = el.value.slice(0, s) + token + el.value.slice(e);
      set(v);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(s + token.length, s + token.length);
      });
    };
    if (kind === "email" && lastFocus.current === "subject" && subjectRef.current) return intoInput(subjectRef.current, setSubject);
    if (kind === "sms" && textRef.current) return intoInput(textRef.current, setBody);
    const ed = editorWrap.current?.querySelector<HTMLElement>("[role=textbox]");
    if (!ed) return;
    if (document.activeElement !== ed) {
      ed.focus();
      const sel = window.getSelection();
      sel?.selectAllChildren(ed);
      sel?.collapseToEnd();
    }
    document.execCommand("insertText", false, token);
  };

  const save = () => {
    setError(null);
    setSaved(false);
    const fd = new FormData();
    if (template) fd.set("id", template.id);
    fd.set("kind", kind);
    fd.set("name", name);
    fd.set("subject", subject);
    fd.set("body", body);
    fd.set("cc", kind === "email" ? cc : "");
    fd.set(
      "recipients",
      JSON.stringify({
        contactIds: toContacts.filter((c) => !isTyped(c)).map((c) => c.id),
        groups: toGroups,
        stages: toStages.map((st) => st.id),
        emails: toContacts.filter(isTyped).map((c) => c.name),
      }),
    );
    start(async () => {
      try {
        const id = await saveTemplate(fd);
        setSaved(true);
        if (!template) router.push(`/templates/${kind}?id=${id}`);
        else router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message.split("\n")[0]! : "Couldn't save");
      }
    });
  };

  return (
    <div className="card space-y-4 p-5">
      <div>
        <label className="label">Template name (only you see this)</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "email" ? "e.g. First reply to a new lead" : "e.g. Missed your call"} className="input" autoFocus={!template} />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium text-slate-500">Insert field:</span>
        {MERGE_FIELDS.map((f) => (
          <button
            key={f.key}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertField(f.key)}
            className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs hover:border-brand-500 hover:text-brand-700"
          >
            {f.label}
          </button>
        ))}
      </div>

      <div>
        <label className="label">To (optional, for sending this to people from here)</label>
        <RecipientPicker groupOptions={groupOptions} kind={kind} contacts={toContacts} groups={toGroups} stages={toStages} onContacts={setToContacts} onGroups={setToGroups} onStages={setToStages} />
        <p className="mt-1 text-xs text-slate-500">
          Everyone gets their own separate {kind === "email" ? "email" : "text"} with their details filled in. These recipients are kept with the template only if you click Save template.
        </p>
      </div>

      {kind === "email" ? (
        <>
          <div>
            <label className="label">Subject</label>
            <input ref={subjectRef} value={subject} onFocus={() => (lastFocus.current = "subject")} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Rental management for your {city} property" className="input" />
          </div>
          <div>
            <label className="label">Cc (optional, copied on every email sent from this template)</label>
            <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder={`e.g. ${brand.exampleEmail}`} className="input" />
          </div>
          <div ref={editorWrap} onFocusCapture={(e) => { if ((e.target as HTMLElement).getAttribute("role") === "textbox") lastFocus.current = "body"; }}>
            <label className="label">Message</label>
            <div className="rounded-md border border-slate-300 px-3 py-2">
              <RichText name="body-editor" initialHtml={template?.body} onChange={setBody} placeholder="Hi {first_name}, …" minHeight={220} className="email-html" editorRef={editor} toolbar="none" />
              <div className="space-y-2 border-t border-slate-100 pt-2">
                {formatting && <FormatBar api={editor} />}
                <div className="flex flex-wrap items-center gap-0.5">
                  <FormattingToggle on={formatting} onChange={setFormatting} />
                  <ToolIcon label="Insert link" onClick={() => editor.current?.openLinkBox()}><Icon d={BottomIcons.link} /></ToolIcon>
                  <EmojiButton onPick={insert} />
                  <DriveButton />
                  <PhotoButton onInsert={insert} onError={setToolError} />
                  <MeetingButton onInsert={insert} />
                </div>
                {toolError && <p className="text-xs text-red-600">{toolError}</p>}
              </div>
            </div>
            <p className="mt-1 text-xs text-slate-500">Your signature is added automatically when you send, so you don&apos;t need it here.</p>
          </div>
        </>
      ) : (
        <div>
          <label className="label">Message</label>
          <textarea ref={textRef} value={body} onChange={(e) => setBody(e.target.value)} rows={6} placeholder={`Hi {first_name}, it's {my_first_name} from ${brand.name}…`} className="input" />
          <p className="mt-1 text-xs text-slate-500">{body.length} characters{body.length > 160 ? ` · about ${Math.ceil(body.length / 153)} text segments` : ""}</p>
        </div>
      )}

      <details className="rounded-md bg-slate-50 p-3 text-sm" open>
        <summary className="cursor-pointer text-xs font-medium text-slate-500">Preview with a sample contact (Sarah Lee, Springfield)</summary>
        <div className="mt-2 space-y-1">
          {kind === "email" && subject && <p className="font-medium">{fillMergeFields(subject, SAMPLE)}</p>}
          {kind === "email" ? (
            <RichHtml html={fillMergeFields(body, SAMPLE, { html: true })} className="email-html text-slate-700" />
          ) : (
            <p className="whitespace-pre-wrap text-slate-700">{fillMergeFields(body, SAMPLE)}</p>
          )}
        </div>
      </details>

      <BulkSend kind={kind} templateId={template?.id ?? null} subject={subject} body={body} cc={kind === "email" ? cc.split(/[\s,;]+/).filter(Boolean) : []} contacts={toContacts} groups={toGroups} stages={toStages} />

      <div className="flex items-center gap-3">
        <button type="button" onClick={save} disabled={pending || !name.trim()} className="btn-primary rounded-full px-5">
          {pending ? "Saving…" : "Save template"}
        </button>
        {saved && !pending && <span className="text-sm text-brand-700">Saved</span>}
        {error && <span className="text-sm text-red-600">{error}</span>}
        {template && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (confirm(`Delete "${template.name}"?`))
                start(async () => {
                  await deleteTemplate(template.id);
                  router.push(`/templates/${kind}`);
                });
            }}
            className="btn-danger ml-auto"
          >
            Delete
          </button>
        )}
      </div>
    </div>
  );
}

type Phase =
  | { step: "idle" }
  | { step: "checking" }
  | { step: "confirm"; list: ResolvedRecipients }
  | { step: "sending"; done: number; total: number; failed: { name: string; error: string }[] }
  | { step: "done"; sent: number; failed: { name: string; error: string }[]; skipped: number };

/** Send the template, as it is on screen, to each recipient separately (one request per person). */
function BulkSend({
  kind,
  templateId,
  subject,
  body,
  cc,
  contacts,
  groups,
  stages,
}: {
  kind: "email" | "sms";
  templateId: string | null;
  subject: string;
  body: string;
  cc: string[];
  contacts: PickedContact[];
  groups: ContactGroup[];
  stages: PickedStage[];
}) {
  const [phase, setPhase] = useState<Phase>({ step: "idle" });
  const [signature, setSignature] = useState(true);
  const [track, setTrack] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const noun = kind === "email" ? "email" : "text";
  const hasRecipients = contacts.length > 0 || groups.length > 0 || stages.length > 0;
  const plain = kind === "email" ? body.replace(/<[^>]*>/g, "").trim() : body.trim();

  const check = async () => {
    setErr(null);
    if (kind === "email" && !subject.trim()) return setErr("Add a subject first.");
    if (!plain) return setErr("Write the message first.");
    setPhase({ step: "checking" });
    try {
      const list = await resolveTemplateRecipients(
        kind,
        contacts.filter((c) => !isTyped(c)).map((c) => c.id),
        groups,
        stages.map((st) => st.id),
        contacts.filter(isTyped).map((c) => c.name),
      );
      setPhase({ step: "confirm", list });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't load the recipients");
      setPhase({ step: "idle" });
    }
  };

  const [sendAt, setSendAt] = useState<Date | null>(null);
  const send = async (list: ResolvedRecipients) => {
    const queue = [...list.ready];
    const total = queue.length;
    const failed: { name: string; error: string }[] = [];
    let done = 0;
    setPhase({ step: "sending", done, total, failed });
    const worker = async () => {
      for (let r = queue.shift(); r; r = queue.shift()) {
        let res: Awaited<ReturnType<typeof sendTemplateToContact>>;
        try {
          const when = kind === "email" && sendAt ? sendAt.toISOString() : null;
          res = r.id.startsWith(TYPED_PREFIX)
            ? await sendTemplateToAddress({ address: r.address, subject, body, cc, includeSignature: signature, track, templateId, sendAt: when })
            : await sendTemplateToContact({ kind, contactId: r.id, subject, body, cc, includeSignature: signature, track, templateId, dealId: r.dealId, sendAt: when });
        } catch (e) {
          res = { ok: false, error: e instanceof Error ? e.message : "Couldn't send" };
        }
        if (!res.ok) failed.push({ name: r.name, error: res.error });
        done++;
        setPhase({ step: "sending", done, total, failed: [...failed] });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setPhase({ step: "done", sent: total - failed.length, failed, skipped: list.skipped.length });
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
      {phase.step === "idle" || phase.step === "checking" ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {kind === "email" ? (
            <SendButton
              label={phase.step === "checking" ? "Getting recipients…" : `Send ${noun}s`}
              disabled={!hasRecipients}
              pending={phase.step === "checking"}
              onSend={() => {
                setSendAt(null);
                check();
              }}
              onSchedule={(d) => {
                setSendAt(d);
                check();
              }}
            />
          ) : (
            <button type="button" onClick={check} disabled={!hasRecipients || phase.step === "checking"} className="btn-primary rounded-full px-5">
              {phase.step === "checking" ? "Getting recipients…" : `Send ${noun}s`}
            </button>
          )}
          {kind === "email" && (
            <>
              <label className="flex items-center gap-1.5 text-slate-600">
                <input type="checkbox" checked={signature} onChange={(e) => setSignature(e.target.checked)} className="accent-brand-700" /> Include my signature
              </label>
              <label className="flex items-center gap-1.5 text-slate-600">
                <input type="checkbox" checked={track} onChange={(e) => setTrack(e.target.checked)} className="accent-brand-700" /> Track opens and clicks
              </label>
            </>
          )}
          {!hasRecipients && <span className="text-slate-500">Add contacts{kind === "email" ? ", email addresses" : ""}, a group or a deal stage in To to send this.</span>}
          {err && <span className="text-red-600">{err}</span>}
        </div>
      ) : phase.step === "confirm" ? (
        <div className="space-y-2">
          {phase.list.ready.length ? (
            <p>
              {sendAt ? "Schedule" : "Send"} <b>{phase.list.ready.length}</b> separate {phase.list.ready.length === 1 ? noun : `${noun}s`}
              {kind === "sms" ? " from (587) 330-5557" : ""}
              {sendAt ? <> to go out <b>{whenLabel(sendAt)}</b></> : ""}? Each person gets their own, with their name filled in, and it&apos;s logged on their contact and deal.
              {phase.list.ready.some((r) => r.id.startsWith(TYPED_PREFIX)) ? " Addresses that aren't contacts get “there” in place of a first name." : ""}
            </p>
          ) : (
            <p>None of these contacts have {kind === "email" ? "an email address" : "a phone number"}, so there&apos;s no one to send to.</p>
          )}
          {phase.list.ready.length > 0 && (
            <p className="text-xs text-slate-500">
              To: {phase.list.ready.slice(0, 12).map((r) => r.name).join(", ")}
              {phase.list.ready.length > 12 ? ` and ${phase.list.ready.length - 12} more` : ""}
            </p>
          )}
          {phase.list.skipped.length > 0 && (
            <p className="text-xs text-amber-700">
              Skipping {phase.list.skipped.length}: {phase.list.skipped.slice(0, 8).map((s) => `${s.name} (${s.reason})`).join(", ")}
              {phase.list.skipped.length > 8 ? ` and ${phase.list.skipped.length - 8} more` : ""}
            </p>
          )}
          <div className="flex gap-2">
            {phase.list.ready.length > 0 && (
              <button type="button" onClick={() => send(phase.list)} className="btn-primary rounded-full px-5">
                {sendAt ? "Schedule" : "Send"} {phase.list.ready.length} {phase.list.ready.length === 1 ? noun : `${noun}s`}
              </button>
            )}
            <button type="button" onClick={() => setPhase({ step: "idle" })} className="btn-secondary rounded-full px-4">Cancel</button>
          </div>
        </div>
      ) : phase.step === "sending" ? (
        <div>
          <p>{sendAt ? "Scheduling" : "Sending"} {phase.done} of {phase.total}… Keep this page open until it finishes.</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-brand-700 transition-all" style={{ width: `${phase.total ? (phase.done / phase.total) * 100 : 0}%` }} />
          </div>
        </div>
      ) : (
        <div className="space-y-1">
          <p className="font-medium text-brand-700">
            {sendAt ? `Scheduled ${phase.sent} ${phase.sent === 1 ? noun : `${noun}s`} for ${whenLabel(sendAt)}. Each one shows on its contact (if they're a contact), where you can cancel it.` : `Sent ${phase.sent} ${phase.sent === 1 ? noun : `${noun}s`}.`}
            {phase.skipped ? ` Skipped ${phase.skipped} with no ${kind === "email" ? "email address" : "phone number"}.` : ""}
          </p>
          {phase.failed.length > 0 && (
            <p className="text-red-600">Couldn&apos;t send to {phase.failed.map((f) => `${f.name} (${f.error})`).join(", ")}</p>
          )}
          <button type="button" onClick={() => setPhase({ step: "idle" })} className="text-brand-700 hover:underline">Done</button>
        </div>
      )}
    </div>
  );
}

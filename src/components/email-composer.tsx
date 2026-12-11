"use client";

import clsx from "clsx";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { sendEmail } from "@/lib/actions";
import { suggestEmails } from "@/lib/deal-contact-actions";
import { combine, duePresets, TASK_TYPES } from "@/lib/due";
import { fillMergeFields } from "@/lib/merge-fields";
import { useOutsideClose } from "./menu";
import { FloatingPanel } from "./floating-panel";
import { Picker } from "./picker";
import type { RecordContext } from "./record-context";
import { BottomIcons, ConfidentialBanner, ConfidentialButton, type ConfidentialSetting, DriveButton, EmojiButton, FormatBar, FormattingToggle, Icon, MeetingButton, PhotoButton, SendButton, SignatureButton, ToolIcon, whenLabel } from "./email-toolbar";
import { type EditorApi, RichHtml, RichText } from "./rich-text";

const MAX_BYTES = 4 * 1024 * 1024;

/** Replying to or forwarding an email from the Inbox: who it goes to, and the Gmail thread it continues. */
export type ReplyDraft = {
  /** "draft": a saved Gmail draft opened from the Inbox; quoteHtml holds its body. */
  mode: "reply" | "replyAll" | "forward" | "draft";
  to: string[];
  cc: string[];
  bcc?: string[];
  draftId?: string;
  subject: string;
  /** The earlier message, quoted under a reply (Gmail style) or as the body of a forward. */
  quoteHtml: string;
  threadId: string | null;
  inReplyTo: string | null;
};

/** Write and send an email through the user's Gmail; it's logged on the record when sent. */
export function EmailComposer({
  ctx,
  onClose,
  template,
  taskId,
  reply,
  autoContact,
}: {
  ctx: RecordContext;
  onClose: () => void;
  template?: string;
  taskId?: string;
  reply?: ReplyDraft;
  /** Inbox: log the email on the contact whose address it goes to, when none is picked. */
  autoContact?: boolean;
}) {
  const path = usePathname();
  const presets = useMemo(() => duePresets(), []);
  const [to, setTo] = useState<string[]>(reply ? reply.to : ctx.contact?.email ? [ctx.contact.email] : []);
  const [cc, setCc] = useState<string[]>(reply?.cc ?? []);
  const [bcc, setBcc] = useState<string[]>(reply?.bcc ?? []);
  const [showCc, setShowCc] = useState(!!reply?.cc.length);
  const forward = reply?.mode === "forward";
  const isDraft = reply?.mode === "draft";
  // Reply or forward quotes the earlier email; a draft just carries its own body.
  const quoted = !!reply && !forward && !isDraft;
  const [showQuote, setShowQuote] = useState(false);
  const [showBcc, setShowBcc] = useState(!!reply?.bcc?.length);
  const [files, setFiles] = useState<File[]>([]);
  const [signature, setSignature] = useState(true);
  const [followUp, setFollowUp] = useState(false);
  const [track, setTrack] = useState(true);
  const [followType, setFollowType] = useState<string>("todo");
  const [followWhen, setFollowWhen] = useState("b3");
  const [contactId, setContactId] = useState(ctx.contact?.id ?? "");
  const [dealId, setDealId] = useState(ctx.dealId ?? "");
  const [subject, setSubject] = useState(reply?.subject ?? "");
  const [bodySeed, setBodySeed] = useState({ html: isDraft ? reply!.quoteHtml : forward ? `<p><br></p>${reply!.quoteHtml}` : "", v: 0 });
  const applyTemplate = (t: PickedTemplate) => {
    if (t.subject) setSubject(fillMergeFields(t.subject, ctx.merge));
    setBodySeed((b) => ({ html: fillMergeFields(t.body, ctx.merge, { html: true }), v: b.v + 1 }));
    if (t.cc?.length) {
      setCc((prev) => [...new Set([...prev, ...t.cc!])]);
      setShowCc(true);
    }
  };
  // Opened from a task like "Send welcome email": start from that template (matched by name or id).
  const [startTemplate] = useState(() => (template ? ctx.emailTemplates.find((t) => t.id === template || t.name.toLowerCase() === template.toLowerCase()) : undefined));
  useEffect(() => {
    if (startTemplate) applyTemplate(startTemplate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<false | "sent" | string>(false);
  const [formatting, setFormatting] = useState(true);
  const [confidential, setConfidential] = useState<ConfidentialSetting>(null);
  const [editConfidential, setEditConfidential] = useState(0);
  const editor = useRef<EditorApi>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const total = files.reduce((n, f) => n + f.size, 0);
  const followDate = presets.find((p) => p.key === followWhen)?.date;

  if (!ctx.gmail.connected) {
    return (
      <FloatingPanel title="Email" onClose={onClose}>
        <div className="space-y-3 p-6 text-sm">
          <p className="font-medium">Connect your Gmail to send emails from the CRM.</p>
          <p className="text-slate-600">Emails go out from your own Gmail account, land in your Sent folder, and are logged on this record automatically.</p>
          <a href={`/api/gmail/connect?back=${encodeURIComponent(path)}`} className="btn-primary rounded-full px-5 py-2">Connect Gmail</a>
        </div>
      </FloatingPanel>
    );
  }

  const submit = (sendAt?: Date) => {
    setError(null);
    if (!to.length) return setError("Add a recipient");
    if (total > MAX_BYTES) return setError("Attachments can be up to 4 MB in total");
    if (confidential && files.length) return setError("Attachments can't be sent in confidential mode. Remove them or turn confidential mode off.");
    const fd = new FormData(formRef.current!);
    fd.delete("attachments");
    files.forEach((f) => fd.append("attachments", f));
    if (sendAt) fd.set("sendAt", sendAt.toISOString());
    start(async () => {
      const res = await sendEmail(fd);
      if (res.ok) {
        setSent(res.scheduledFor ? `Scheduled for ${whenLabel(new Date(res.scheduledFor))}` : "sent");
        setTimeout(onClose, res.scheduledFor ? 1800 : 900);
      } else setError(res.error);
    });
  };
  const insert = (html: string) => editor.current?.insertHtml(html);

  return (
    <FloatingPanel
      title={reply ? (isDraft ? "Draft" : forward ? "Forward" : "Reply") : "Email"}
      onClose={onClose}
      footer={
        <div className="space-y-2">
          {formatting && <FormatBar api={editor} />}
          <div className="flex items-center gap-1">
            <SendButton
              label={sent === "sent" ? "Sent ✓" : sent ? "Scheduled ✓" : pending ? "Sending…" : "Send"}
              pending={pending || !!sent}
              onSend={() => submit()}
              onSchedule={(d) => submit(d)}
            />
            <div className="ml-1 flex min-w-0 flex-1 flex-wrap items-center gap-0.5">
              <FormattingToggle on={formatting} onChange={setFormatting} />
              <ToolIcon label="Attach files" onClick={() => fileRef.current?.click()}><Icon d={BottomIcons.attach} /></ToolIcon>
              <ToolIcon label="Insert link" onClick={() => editor.current?.openLinkBox()}><Icon d={BottomIcons.link} /></ToolIcon>
              <EmojiButton onPick={insert} />
              <DriveButton />
              <PhotoButton onInsert={insert} onError={setError} />
              <ConfidentialButton openSignal={editConfidential} value={confidential} onChange={setConfidential} defaultPhone={ctx.contact?.phone} />
              <SignatureButton on={signature} onChange={setSignature} hasSignature={!!ctx.gmail.signature} name={ctx.me.name} />
              <MeetingButton onInsert={insert} />
            </div>
          </div>
          {typeof sent === "string" && sent !== "sent" && <p className="text-sm font-medium text-brand-700">{sent}. It will go out from your Gmail then; you can cancel it on the record.</p>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-2">
            <div className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} className="mt-1 size-4 accent-brand-600" aria-label="Create a follow-up task" />
              <div>
                <div className="flex flex-wrap items-center gap-1">
                  Create a <Picker value={followType} options={TASK_TYPES} onChange={setFollowType} /> task to follow up
                </div>
                <Picker value={followWhen} options={presets.map((p) => ({ key: p.key, label: p.label }))} onChange={setFollowWhen} />
              </div>
            </div>
            <label className="ml-auto flex items-center gap-2 text-sm" title="Logs on the timeline when the email is opened and links are clicked">
              <input type="checkbox" checked={track} onChange={(e) => setTrack(e.target.checked)} className="size-4 accent-brand-600" />
              Track opens and clicks
            </label>
          </div>
          {error && <p className="w-full text-sm text-red-600">{error}</p>}
        </div>
      }
    >
      <form ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(); }} className="px-5">
        <input type="hidden" name="to" value={to.join(",")} />
        {taskId && <input type="hidden" name="completeTaskId" value={taskId} />}
        <input type="hidden" name="cc" value={cc.join(",")} />
        <input type="hidden" name="bcc" value={bcc.join(",")} />
        <input type="hidden" name="contactId" value={contactId} />
        <input type="hidden" name="dealId" value={dealId} />
        <input type="hidden" name="includeSignature" value={signature ? "on" : ""} />
        <input type="hidden" name="followUp" value={followUp ? "on" : ""} />
        <input type="hidden" name="track" value={track ? "on" : ""} />
        <input type="hidden" name="followUpType" value={followType} />
        <input type="hidden" name="followUpDueAt" value={followDate ? (combine(ymdLocal(followDate), "08:00") ?? "") : ""} />
        <input type="hidden" name="confidential" value={confidential ? "on" : ""} />
        <input type="hidden" name="confidentialDays" value={confidential?.days ?? ""} />
        <input type="hidden" name="confidentialPasscode" value={confidential?.passcode ? "on" : ""} />
        <input type="hidden" name="confidentialPhone" value={confidential?.phone ?? ""} />
        {reply?.threadId && <input type="hidden" name="threadId" value={reply.threadId} />}
        {reply?.inReplyTo && !forward && <input type="hidden" name="inReplyTo" value={reply.inReplyTo} />}
        {quoted && <input type="hidden" name="quoteHtml" value={reply!.quoteHtml} />}
        {reply?.draftId && <input type="hidden" name="draftId" value={reply.draftId} />}
        {autoContact && <input type="hidden" name="autoContact" value="on" />}

        <div className="flex items-center gap-2 border-b border-slate-200 py-2">
          <TemplatePicker
            templates={ctx.emailTemplates}
            onPick={applyTemplate}
          />
          {!ctx.contact?.email && !reply && <span className="text-xs text-slate-500">This record has no email address; add one in To.</span>}
        </div>
        <Row label="To">
          <Chips values={to} onChange={setTo} placeholder={to.length ? "" : "Add recipients"} />
        </Row>
        <Row label="From">
          <div className="flex items-center gap-3">
            <span className="flex-1 text-sm">{ctx.me.name} ({ctx.gmail.address})</span>
            {!showCc && <button type="button" onClick={() => setShowCc(true)} className="text-sm font-semibold text-brand-700">Cc</button>}
            {!showBcc && <button type="button" onClick={() => setShowBcc(true)} className="text-sm font-semibold text-brand-700">Bcc</button>}
          </div>
        </Row>
        {showCc && <Row label="Cc"><Chips values={cc} onChange={setCc} autoFocus /></Row>}
        {showBcc && <Row label="Bcc"><Chips values={bcc} onChange={setBcc} autoFocus={!showCc} /></Row>}
        <Row label="Subject">
          <input name="subject" autoFocus={!reply} value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
        </Row>

        <div className="py-3">
          <RichText
            key={bodySeed.v}
            initialHtml={bodySeed.html}
            name="bodyHtml"
            autoFocus={!!reply}
            editorRef={editor}
            toolbar="none"
            minHeight={140}
            placeholder="Write your email…"
            footer={
              <>
                {quoted && (
                  <div className="mt-2">
                    <button type="button" onClick={() => setShowQuote((q) => !q)} className="rounded bg-slate-100 px-2 text-xs font-bold leading-4 text-slate-600 hover:bg-slate-200" title={showQuote ? "Hide the quoted email" : "Show the quoted email"} aria-label="Show trimmed content">
                      •••
                    </button>
                    {showQuote && <RichHtml html={reply!.quoteHtml} className="email-html mt-2 border-l-2 border-slate-200 pl-3 text-sm text-slate-600" />}
                  </div>
                )}
                {signature && ctx.gmail.signature && (
                  <div className="group relative mt-2 border-t border-dashed border-slate-200 pt-2 text-sm text-slate-700">
                    <RichHtml html={ctx.gmail.signature} className="email-html" />
                    <div className="absolute right-0 top-2 flex gap-2 text-xs opacity-0 group-hover:opacity-100">
                      <a href="/settings?s=signature" className="text-brand-700 hover:underline">Edit</a>
                      <button type="button" onClick={() => setSignature(false)} className="text-slate-500 hover:underline">Remove</button>
                    </div>
                  </div>
                )}
                {!signature && ctx.gmail.signature && (
                  <button type="button" onClick={() => setSignature(true)} className="mt-2 self-start text-xs text-brand-700 hover:underline">Add signature</button>
                )}
                {!ctx.gmail.signature && <a href="/settings?s=signature" className="mt-2 self-start text-xs text-brand-700 hover:underline">Set up your signature</a>}
                {files.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {files.map((f, i) => (
                      <li key={i} className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs">
                        📎 {f.name} <span className="text-slate-400">{kb(f.size)}</span>
                        <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} className="text-slate-400 hover:text-red-600" aria-label={`Remove ${f.name}`}>✕</button>
                      </li>
                    ))}
                  </ul>
                )}
                {total > MAX_BYTES && <p className="mt-1 text-xs text-red-600">Attachments are over the 4 MB limit.</p>}
                {confidential && <ConfidentialBanner value={confidential} onEdit={() => setEditConfidential((n) => n + 1)} onOff={() => setConfidential(null)} />}
              </>
            }
          />
          <div className="mt-1 flex items-center justify-end">
            <input ref={fileRef} type="file" multiple className="hidden" onChange={(e) => { setFiles([...files, ...Array.from(e.target.files ?? [])]); e.target.value = ""; }} />
            <Associations ctx={ctx} contactId={contactId} setContactId={setContactId} dealId={dealId} setDealId={setDealId} />
          </div>
        </div>
      </form>
    </FloatingPanel>
  );
}

function ymdLocal(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 border-b border-slate-200 py-2">
      <span className="w-16 shrink-0 text-sm font-semibold">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Email address chips: type and press Enter, comma or space. */
const FULL_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * To / Cc / Bcc box. Type any address and press Enter, comma or space to add it, or start typing a
 * contact's name or email and click a suggestion to add their address.
 */
export function Chips({ values, onChange, placeholder, autoFocus }: { values: string[]; onChange: (v: string[]) => void; placeholder?: string; autoFocus?: boolean }) {
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const [sugs, setSugs] = useState<{ id: string; name: string; email: string }[]>([]);
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    const term = draft.trim();
    if (term.length < 1) {
      setSugs([]);
      return;
    }
    const n = ++seq.current;
    const t = setTimeout(() => {
      suggestEmails(term)
        .then((r) => {
          if (n !== seq.current) return;
          setSugs(r);
          // Enter picks the top match, unless a full address was typed and that's not a contact's.
          setActive(r.length && !(FULL_EMAIL.test(term) && !r.some((x) => x.email.toLowerCase() === term.toLowerCase())) ? 0 : -1);
        })
        .catch(() => setSugs([]));
    }, 120);
    return () => clearTimeout(t);
  }, [draft]);

  const have = new Set(values.map((v) => v.toLowerCase()));
  const shown = sugs.filter((x) => !have.has(x.email.toLowerCase()));
  const open = focused && draft.trim() !== "" && shown.length > 0;

  const commit = () => {
    const parts = draft.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length) onChange([...values, ...parts.filter((p) => !values.includes(p))]);
    setDraft("");
  };
  const pick = (email: string) => {
    if (!have.has(email.toLowerCase())) onChange([...values, email]);
    setDraft("");
    setSugs([]);
    inputRef.current?.focus();
  };
  return (
    <div className="relative flex flex-wrap items-center gap-1.5">
      {values.map((v) => (
        <span key={v} className={clsx("flex items-center gap-1.5 rounded border px-2 py-0.5 text-sm", FULL_EMAIL.test(v) ? "border-slate-300 bg-slate-100" : "border-red-300 bg-red-50 text-red-700")}>
          {v}
          <button type="button" onClick={() => onChange(values.filter((x) => x !== v))} className="text-slate-500 hover:text-slate-900" aria-label={`Remove ${v}`}>✕</button>
        </span>
      ))}
      <input
        ref={inputRef}
        value={draft}
        autoFocus={autoFocus}
        autoComplete="off"
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onKeyDown={(e) => {
          if (open && e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, shown.length - 1));
          } else if (open && e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, -1));
          } else if (open && active >= 0 && shown[active] && (e.key === "Enter" || e.key === "Tab")) {
            e.preventDefault();
            pick(shown[active]!.email);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            setSugs([]);
          } else if (["Enter", ",", ";", "Tab"].includes(e.key) && draft.trim()) {
            if (e.key !== "Tab") e.preventDefault();
            commit();
          } else if (e.key === " " && draft.trim() && (FULL_EMAIL.test(draft.trim()) || !shown.length)) {
            // Space adds a typed address, but lets you keep typing a full name ("Jane Smith") to search.
            e.preventDefault();
            commit();
          } else if (e.key === "Backspace" && !draft && values.length) onChange(values.slice(0, -1));
        }}
        placeholder={placeholder}
        className="min-w-32 flex-1 py-0.5 text-base outline-none md:text-sm"
        aria-autocomplete="list"
        aria-expanded={open}
      />
      {open && (
        <ul className="absolute left-0 top-full z-50 mt-1 max-h-64 w-full max-w-md overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {shown.map((x, i) => (
            <li key={x.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(x.email)}
                className={clsx("flex w-full flex-col px-3 py-2 text-left", i === active ? "bg-brand-50" : "hover:bg-slate-50")}
              >
                <span className="truncate text-sm font-medium text-slate-800">{x.name}</span>
                <span className="truncate text-xs text-slate-500">{x.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** "Associated with N records ▾": pick the contact and deal an activity belongs to. */
export function Associations({
  ctx,
  contactId,
  setContactId,
  dealId,
  setDealId,
}: {
  ctx: RecordContext;
  contactId: string;
  setContactId: (v: string) => void;
  dealId: string;
  setDealId: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const n = (contactId ? 1 : 0) + (dealId ? 1 : 0);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-sm font-semibold">
        Associated with {n} record{n === 1 ? "" : "s"}
        <svg viewBox="0 0 10 6" className="size-2.5 fill-current"><path d="M0 0h10L5 6z" /></svg>
      </button>
      {open && (
        <div className="absolute bottom-full right-0 z-50 mb-1 w-72 space-y-3 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
          <div>
            <label className="label">Contact</label>
            <select value={contactId} onChange={(e) => setContactId(e.target.value)} className="input">
              <option value="">None</option>
              {ctx.contact && <option value={ctx.contact.id}>{ctx.contact.name}</option>}
            </select>
          </div>
          <div>
            <label className="label">Deal</label>
            <select value={dealId} onChange={(e) => setDealId(e.target.value)} className="input">
              <option value="">None</option>
              {ctx.deals.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <button type="button" onClick={() => setOpen(false)} className="btn-secondary w-full">Done</button>
        </div>
      )}
    </div>
  );
}

type PickedTemplate = RecordContextTemplates[number];
type RecordContextTemplates = RecordContext["emailTemplates"];

/** "Templates ▾" in the composer: pick a saved email; its {fields} are filled from this record. */
function TemplatePicker({ templates, onPick }: { templates: RecordContextTemplates; onPick: (t: PickedTemplate) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useOutsideClose(open, () => setOpen(false));
  const shown = templates.filter((t) => `${t.name} ${t.subject ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 rounded px-1 py-0.5 text-sm font-semibold hover:bg-slate-100">
        Templates
        <svg viewBox="0 0 10 6" className="size-2.5 fill-current"><path d="M0 0h10L5 6z" /></svg>
      </button>
      {open && (
        <div className="absolute left-0 z-50 mt-1 w-80 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {templates.length > 5 && (
            <div className="p-2">
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search templates" className="w-full rounded-full border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-brand-500" />
            </div>
          )}
          <ul className="max-h-72 overflow-y-auto">
            {shown.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => {
                    onPick(t);
                    setOpen(false);
                  }}
                  className="block w-full px-4 py-2 text-left hover:bg-slate-100"
                >
                  <span className="block text-sm font-medium">{t.name}</span>
                  {t.subject && <span className="block truncate text-xs text-slate-500">{t.subject}</span>}
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="px-4 py-2 text-sm text-slate-400">{templates.length ? "No matches" : "No email templates yet"}</li>}
          </ul>
          <a href="/templates/email" className="block border-t border-slate-100 px-4 py-2 text-sm text-brand-700 hover:bg-slate-50">Manage templates</a>
        </div>
      )}
    </div>
  );
}

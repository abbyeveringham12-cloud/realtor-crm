"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { getTextInboxes, sendText } from "@/lib/actions";
import { fillMergeFields } from "@/lib/merge-fields";
import { pickDefaultInbox } from "@/lib/quo-defaults";
import { FloatingPanel } from "./floating-panel";
import { useOutsideClose } from "./menu";
import type { RecordContext } from "./record-context";

type Inbox = { id: string; number: string; name: string | null };

const LAST_INBOX_KEY = "crm:last-quo-inbox";


/** Send a text through Quo from a contact or deal, with text templates that fill in the contact's first name. */
export function TextComposer({ ctx, onClose }: { ctx: RecordContext; onClose: () => void }) {
  const [to, setTo] = useState(ctx.contact?.phone ?? "");
  const [body, setBody] = useState("");
  const [inboxes, setInboxes] = useState<Inbox[] | null>(null);
  const [from, setFrom] = useState("");
  const [error, setError] = useState<string | null>(ctx.quoReady ? null : "Texting isn't set up yet: a Quo API key needs to be added in Netlify.");
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!ctx.quoReady) return;
    getTextInboxes().then((r) => {
      if (!r.ok) return setError(r.error);
      setInboxes(r.inboxes);
      let last: string | null = null;
      try {
        last = localStorage.getItem(LAST_INBOX_KEY);
      } catch {}
      setFrom(pickDefaultInbox(r.inboxes, last, r.mine)?.id ?? "");
    });
  }, [ctx.quoReady]);

  const segments = body.length <= 160 ? 1 : Math.ceil(body.length / 153);

  function send() {
    setError(null);
    const form = new FormData();
    form.set("to", to);
    form.set("from", from);
    form.set("body", body);
    if (ctx.contact) form.set("contactId", ctx.contact.id);
    if (ctx.dealId) form.set("dealId", ctx.dealId);
    start(async () => {
      const r = await sendText(form);
      if (!r.ok) return setError(r.error);
      try {
        localStorage.setItem(LAST_INBOX_KEY, from);
      } catch {}
      setSent(true);
      setTimeout(onClose, 900);
    });
  }

  return (
    <FloatingPanel
      title="Text"
      onClose={onClose}
      footer={
        <div className="flex items-center gap-3">
          {error && <p className="flex-1 text-sm text-red-600">{error}</p>}
          {sent && <p className="flex-1 text-sm text-emerald-700">Sent.</p>}
          <button
            type="button"
            onClick={send}
            disabled={pending || sent || !ctx.quoReady || !from || !to.trim() || !body.trim()}
            className="btn-primary ml-auto"
          >
            {pending ? "Sending…" : "Send text"}
          </button>
        </div>
      }
    >
      <div className="divide-y divide-slate-200 text-sm">
        <label className="flex items-center gap-3 px-4 py-2">
          <span className="w-12 text-slate-500">To</span>
          <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Phone number" className="flex-1 outline-none" />
          {ctx.contact && <span className="text-xs text-slate-400">{ctx.contact.name}</span>}
        </label>
        <label className="flex items-center gap-3 px-4 py-2">
          <span className="w-12 text-slate-500">From</span>
          {inboxes === null && ctx.quoReady ? (
            <span className="text-slate-400">Loading your Quo numbers…</span>
          ) : (
            <select value={from} onChange={(e) => setFrom(e.target.value)} className="flex-1 bg-transparent outline-none" disabled={!inboxes?.length}>
              {(inboxes ?? []).map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name ? `${i.name} · ${formatPhone(i.number)}` : formatPhone(i.number)}
                </option>
              ))}
            </select>
          )}
        </label>
        <div className="flex items-center gap-2 px-4 py-1.5">
          <SmsTemplatePicker
            templates={ctx.smsTemplates}
            onPick={(t) => {
              setBody(fillMergeFields(t.body, ctx.merge));
              textRef.current?.focus();
            }}
          />
        </div>
        <div className="p-4">
          <textarea
            ref={textRef}
            autoFocus={!!to}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={7}
            maxLength={1600}
            placeholder={`Hi ${ctx.merge.first_name || "there"}, …`}
            className="w-full resize-y outline-none"
          />
          <p className="mt-1 text-right text-xs text-slate-500">
            {body.length} characters{segments > 1 ? ` · ${segments} text segments` : ""}
          </p>
        </div>
      </div>
    </FloatingPanel>
  );
}

function SmsTemplatePicker({ templates, onPick }: { templates: RecordContext["smsTemplates"]; onPick: (t: RecordContext["smsTemplates"][number]) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useOutsideClose(open, () => setOpen(false));
  const shown = templates.filter((t) => `${t.name} ${t.body}`.toLowerCase().includes(q.toLowerCase()));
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
                  <span className="block truncate text-xs text-slate-500">{t.body}</span>
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="px-4 py-2 text-sm text-slate-400">{templates.length ? "No matches" : "No text templates yet"}</li>}
          </ul>
          <a href="/templates/sms" className="block border-t border-slate-100 px-4 py-2 text-sm text-brand-700 hover:bg-slate-50">Manage templates</a>
        </div>
      )}
    </div>
  );
}

function formatPhone(n: string) {
  const d = n.replace(/\D/g, "");
  return d.length === 11 && d.startsWith("1") ? `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}` : n;
}

"use client";

import clsx from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { MessageView, ThreadView as Thread } from "@/lib/gmail-inbox";
import { addEmailContact, type InboxAction, inboxAction } from "@/lib/inbox-actions";
import { EmailComposer, type ReplyDraft } from "../email-composer";
import type { RecordContext } from "../record-context";
import { EmailFrame } from "./email-frame";
import { I, Ico, IconBtn } from "./icons";
import { Avatar } from "./inbox-list";

type Msg = MessageView & { dateLabel: string; quoteLine: string };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const emailsIn = (v: string) => (v.match(/[^\s<>,;"']+@[^\s<>,;"']+\.[^\s<>,;"']+/g) ?? []).map((a) => a.toLowerCase());
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** One open conversation: Gmail's message cards, the CRM contact, and Reply / Reply all / Forward. */
export function ThreadView({
  thread,
  backHref,
  folder,
  canModify,
  ctx,
  me,
}: {
  thread: Omit<Thread, "messages"> & { messages: Msg[] };
  backHref: string;
  folder: string;
  canModify: boolean;
  ctx: RecordContext;
  me: { email: string };
}) {
  const router = useRouter();
  const msgs = thread.messages;
  const [open, setOpen] = useState<Set<string>>(() => new Set(msgs.filter((m, i) => m.unread || i === msgs.length - 1).map((m) => m.id)));
  const [draft, setDraft] = useState<ReplyDraft | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [starred, setStarred] = useState(thread.labels.includes("STARRED"));
  const [adding, startAdding] = useTransition();
  const labels = new Set(thread.labels);
  // Opening it marked it read: refresh once so the Inbox count in the left column drops.
  const [hadUnread] = useState(() => msgs.some((m) => m.unread));
  useEffect(() => {
    if (hadUnread && canModify) router.refresh();
  }, [hadUnread, canModify, router]);

  const act = async (action: InboxAction, leave: boolean) => {
    setProblem(null);
    if (!canModify) return setProblem("Click Reconnect Google at the top to allow this.");
    if (action === "star" || action === "unstar") setStarred(action === "star");
    const res = await inboxAction(action, [thread.id]);
    if (!res.ok) return setProblem(res.error);
    if (leave) router.push(backHref);
    else router.refresh();
  };

  const startReply = (mode: ReplyDraft["mode"], m: Msg) => {
    const fromMe = m.fromEmail === me.email;
    const sender = fromMe ? emailsIn(m.to) : [m.fromEmail];
    const subject = thread.subject.replace(/^(re|fwd?):\s*/i, "");
    setDraft({
      mode,
      to: mode === "forward" ? [] : mode === "replyAll" ? [...sender, ...(fromMe ? [] : emailsIn(m.to).filter((a) => a !== me.email && !sender.includes(a)))] : sender,
      cc: mode === "replyAll" ? emailsIn(m.cc).filter((a) => a !== me.email && !sender.includes(a)) : [],
      subject: `${mode === "forward" ? "Fwd" : "Re"}: ${subject}`,
      quoteHtml:
        mode === "forward"
          ? `<div>---------- Forwarded message ---------<br>From: <b>${esc(m.from)}</b><br>Date: ${esc(m.dateLabel.replace(/ \(.*\)$/, ""))}<br>Subject: ${esc(thread.subject)}<br>To: ${esc(m.to)}${m.cc ? `<br>Cc: ${esc(m.cc)}` : ""}<br><br></div>${m.quoteHtml}`
          : `<div>${m.quoteLine}</div><blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${m.quoteHtml}</blockquote>`,
      threadId: thread.id,
      inReplyTo: m.messageIdHeader || null,
    });
  };
  const last = msgs[msgs.length - 1];
  const lastOther = [...msgs].reverse().find((m) => m.fromEmail !== me.email) ?? last;
  const replyAllUseful = last ? [...emailsIn(last.to), ...emailsIn(last.cc)].filter((a) => a !== me.email).length > 1 : false;
  const newPerson = !thread.contact ? thread.people.find((p) => p.name) ?? thread.people[0] : null;

  return (
    <div className="pb-24 md:pb-6">
      {/* Toolbar */}
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 flex h-12 items-center gap-1 border-b border-slate-100 bg-white px-2 md:top-12 md:px-3">
        <Link href={backHref} className="flex size-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-200/70" aria-label="Back" title="Back">
          <Ico d={I.back} />
        </Link>
        {labels.has("INBOX") && <IconBtn label="Archive" d={I.archive} onClick={() => act("archive", true)} />}
        {!labels.has("INBOX") && !labels.has("TRASH") && !labels.has("SPAM") && folder !== "sent" && <IconBtn label="Move to Inbox" d={I.inbox} onClick={() => act("inbox", false)} />}
        {labels.has("SPAM") ? <IconBtn label="Not spam" d={I.inbox} onClick={() => act("notspam", true)} /> : !labels.has("TRASH") && <IconBtn label="Report spam" d={I.spam} onClick={() => act("spam", true)} />}
        {labels.has("TRASH") ? <IconBtn label="Move out of Trash" d={I.restore} onClick={() => act("untrash", true)} /> : <IconBtn label="Delete" d={I.trash} onClick={() => act("trash", true)} />}
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <IconBtn label="Mark as unread" d={I.unread} onClick={() => act("unread", true)} />
        <IconBtn label={starred ? "Starred" : "Not starred"} d={I.star} filled={starred} onClick={() => act(starred ? "unstar" : "star", false)} active={starred} />
      </div>
      {problem && <p className="border-b border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">{problem}</p>}

      <div className="px-3 pt-4 md:pl-[4.5rem] md:pr-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-normal text-slate-900 md:text-[22px]">{thread.subject}</h1>
          {labels.has("INBOX") && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-xs text-slate-700">Inbox</span>}
          {labels.has("SPAM") && <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs text-red-700">Spam</span>}
          {labels.has("TRASH") && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-xs text-slate-700">Trash</span>}
        </div>

        {/* CRM link */}
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-brand-100 bg-brand-50 px-3 py-2 text-sm">
          <Ico d={I.person} className="mt-0.5 size-4 text-brand-700" />
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          {thread.contact ? (
            <>
              <span><b>{thread.contact.name}</b> is in the CRM. Replies you send here are logged on their timeline.</span>
              <Link href={`/contacts/${thread.contact.id}`} className="ml-auto font-semibold text-brand-700 hover:underline">Open contact</Link>
            </>
          ) : newPerson ? (
            <>
              <span>{newPerson.name || newPerson.email} isn&apos;t in the CRM yet.</span>
              <button
                type="button"
                disabled={adding}
                onClick={() =>
                  startAdding(async () => {
                    const res = await addEmailContact(newPerson.email, newPerson.name);
                    if (res.ok) router.refresh();
                    else setProblem(res.error);
                  })
                }
                className="ml-auto flex items-center gap-1 font-semibold text-brand-700 hover:underline disabled:opacity-50"
              >
                <Ico d={I.plus} className="size-4" />
                {adding ? "Adding…" : "Add to CRM"}
              </button>
            </>
          ) : (
            <span>Only you are on this email.</span>
          )}
          </div>
        </div>
      </div>

      {msgs.length === 0 && (
        <p className="px-3 py-6 text-sm text-slate-600 md:pl-[4.5rem]">
          This conversation only has a draft. Open it from <Link href="/inbox?f=drafts" className="font-semibold text-brand-700 hover:underline">Drafts</Link> to finish and send it.
        </p>
      )}
      <div className="mt-2">
        {msgs.map((m, i) => (
          <Message
            key={m.id}
            m={m}
            expanded={open.has(m.id) || msgs.length === 1}
            onToggle={() => setOpen((s) => { const n = new Set(s); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; })}
            onReply={() => startReply("reply", m)}
            first={i === 0}
          />
        ))}
      </div>

      {last && (
        <div className="flex flex-wrap gap-2 px-3 pt-4 md:pl-[4.5rem]">
          <ReplyBtn d={I.reply} label="Reply" onClick={() => startReply("reply", lastOther!)} />
          {replyAllUseful && <ReplyBtn d={I.replyAll} label="Reply all" onClick={() => startReply("replyAll", last)} />}
          <ReplyBtn d={I.forward} label="Forward" onClick={() => startReply("forward", last)} />
        </div>
      )}

      {draft && (
        <EmailComposer
          key={`${draft.mode}-${draft.inReplyTo}`}
          ctx={ctx}
          reply={draft}
          autoContact
          onClose={() => {
            setDraft(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function ReplyBtn({ d, label, onClick }: { d: string; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-2 rounded-full border border-slate-400 px-5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
      <Ico d={d} className="size-4" />
      {label}
    </button>
  );
}

function Message({ m, expanded, onToggle, onReply, first }: { m: Msg; expanded: boolean; onToggle: () => void; onReply: () => void; first: boolean }) {
  const [details, setDetails] = useState(false);
  const [full, setFull] = useState(false);
  const toNames = emailsIn(m.to).map((a) => a.split("@")[0]).join(", ");
  return (
    <div className={clsx("border-slate-100 px-3 md:pr-6", !first && "border-t")}>
      <div className={clsx("flex cursor-pointer items-start gap-3 py-3", expanded && "pb-1")} onClick={onToggle}>
        <Avatar name={m.fromName === "me" ? "Me" : m.fromName} className="md:mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 truncate text-sm">
              <b className="text-slate-900">{m.fromName}</b>
              {expanded && m.fromName !== "me" && <span className="ml-1 text-xs text-slate-600">&lt;{m.fromEmail}&gt;</span>}
            </span>
            <span className="ml-auto shrink-0 text-xs text-slate-600">
              <span className="hidden sm:inline">{m.dateLabel}</span>
              <span className="sm:hidden">{m.dateLabel.replace(/ \(.*\)$/, "").replace(/^\w+, /, "")}</span>
            </span>
            {expanded && (
              <span className="hidden sm:block" onClick={(e) => e.stopPropagation()}>
                <IconBtn label="Reply" d={I.reply} onClick={onReply} className="-my-2 size-8" />
              </span>
            )}
          </div>
          {expanded ? (
            <button type="button" onClick={(e) => { e.stopPropagation(); setDetails((d) => !d); }} className="flex items-center gap-1 text-xs text-slate-600">
              to {toNames || "(no recipient)"}
              <svg viewBox="0 0 10 6" className="size-2 fill-current" aria-hidden><path d="M0 0h10L5 6z" /></svg>
            </button>
          ) : (
            <p className="truncate text-sm text-slate-600">{m.snippet}</p>
          )}
          {expanded && details && (
            <dl className="mt-2 grid w-fit grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-md border border-slate-200 bg-white p-3 text-xs shadow-sm" onClick={(e) => e.stopPropagation()}>
              <dt className="text-right text-slate-500">from:</dt><dd className="break-all">{m.from}</dd>
              <dt className="text-right text-slate-500">to:</dt><dd className="break-all">{m.to}</dd>
              {m.cc && (<><dt className="text-right text-slate-500">cc:</dt><dd className="break-all">{m.cc}</dd></>)}
              <dt className="text-right text-slate-500">date:</dt><dd>{m.dateLabel}</dd>
            </dl>
          )}
        </div>
      </div>
      {expanded && (
        <div className="pb-4 md:pl-[3.25rem]">
          <EmailFrame html={full || !m.trimmedHtml ? m.html : m.trimmedHtml} />
          {m.trimmedHtml && (
            <button type="button" onClick={() => setFull((f) => !f)} className="mt-1 rounded bg-slate-100 px-2 text-xs font-bold leading-4 text-slate-600 hover:bg-slate-200" title={full ? "Hide expanded content" : "Show trimmed content"} aria-label={full ? "Hide expanded content" : "Show trimmed content"}>
              •••
            </button>
          )}
          {m.attachments.length > 0 && (
            <div className="mt-3 border-t border-slate-100 pt-3">
              <p className="mb-2 text-xs font-semibold text-slate-600">{m.attachments.length} attachment{m.attachments.length === 1 ? "" : "s"}</p>
              <ul className="flex flex-wrap gap-2">
                {m.attachments.map((a) => (
                  <li key={a.url}>
                    <a href={a.url} target="_blank" rel="noreferrer" className="flex max-w-60 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm hover:bg-slate-50">
                      <Ico d={I.clip} className="size-4 text-slate-500" />
                      <span className="min-w-0 flex-1 truncate">{a.name}</span>
                      <span className="shrink-0 text-xs text-slate-500">{kb(a.size)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

"use client";

import clsx from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { ThreadRow } from "@/lib/gmail-inbox";
import { type InboxAction, inboxAction, loadDraft } from "@/lib/inbox-actions";
import { EmailComposer, type ReplyDraft } from "../email-composer";
import type { RecordContext } from "../record-context";
import { I, Ico, IconBtn } from "./icons";

type Row = ThreadRow & { dateLabel: string };

const AVATAR_COLORS = ["#0b749b", "#00307d", "#f78fc9", "#5b8def", "#16a34a", "#d97706", "#7c3aed", "#db2777"];
export function Avatar({ name, className }: { name: string; className?: string }) {
  const letter = (name.replace(/^To:\s*/, "").trim()[0] ?? "?").toUpperCase();
  const color = AVATAR_COLORS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return (
    <span className={clsx("flex size-10 shrink-0 items-center justify-center rounded-full text-base font-semibold text-white", className)} style={{ background: color }} aria-hidden>
      {letter}
    </span>
  );
}

/** The conversation list: Gmail's rows, checkboxes, star, hover actions and paging. */
export function InboxList({
  rows: initial,
  folder,
  folderLabel,
  threadQuery,
  canModify,
  error,
  range,
  newerHref,
  olderHref,
  ctx,
  tabs,
}: {
  ctx?: RecordContext;
  /** Inbox: Gmail's Primary / Promotions / Social / Updates tabs. */
  tabs?: { key: string; label: string; href: string; active: boolean }[] | null;
  rows: Row[];
  folder: string;
  folderLabel: string;
  threadQuery: string;
  canModify: boolean;
  error: string | null;
  range: string | null;
  newerHref: string | null;
  olderHref: string | null;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  useEffect(() => setRows(initial), [initial]);
  const [draft, setDraft] = useState<ReplyDraft | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  // New mail shows up on its own, like Gmail (paused while emails are ticked).
  useEffect(() => {
    if (selected.size || draft) return;
    const t = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(t);
  }, [router, selected.size, draft]);

  const open = async (r: Row) => {
    if (!r.draftId) return router.push(`/inbox/${r.id}${threadQuery ? `?${threadQuery}` : ""}`);
    // Drafts open in the composer, like Gmail, to finish and send.
    setProblem(null);
    setOpening(r.draftId);
    const res = await loadDraft(r.draftId);
    setOpening(null);
    if (!res.ok) return setProblem(res.error);
    const d = res.draft;
    setDraft({ mode: "draft", draftId: d.draftId, to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, quoteHtml: d.html, threadId: d.threadId, inReplyTo: d.inReplyTo });
  };
  const all = rows.length > 0 && selected.size === rows.length;
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const run = async (action: InboxAction, ids: string[]) => {
    setProblem(null);
    if (!canModify) return setProblem("Click Reconnect Google at the top to allow this.");
    // Show the change straight away; Gmail catches up a moment later.
    const removes = ["discard", "archive", "trash", "untrash", "spam", "notspam"].includes(action) || (folder === "starred" && action === "unstar") || (folder === "important" && action === "unimportant");
    setRows((rs) =>
      removes
        ? rs.filter((r) => !ids.includes(r.id))
        : rs.map((r) => (ids.includes(r.id) ? { ...r, unread: action === "unread" ? true : action === "read" ? false : r.unread, starred: action === "star" ? true : action === "unstar" ? false : r.starred, important: action === "important" ? true : action === "unimportant" ? false : r.important } : r)),
    );
    setSelected(new Set());
    const res = await inboxAction(action, ids);
    if (!res.ok) setProblem(res.error);
    router.refresh();
  };

  const sel = [...selected];
  const isDrafts = folder === "drafts";
  // In Drafts, actions work on the drafts themselves.
  const draftIds = (ids: string[]) => ids;
  const anyUnread = rows.some((r) => selected.has(r.id) && r.unread);
  const inTrash = folder === "trash";
  const inSpam = folder === "spam";

  return (
    <div>
      {/* Toolbar */}
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 flex h-12 items-center gap-1 border-b border-slate-100 bg-white px-2 md:top-12 md:px-3">
        <label className="flex size-9 items-center justify-center rounded-full hover:bg-slate-200/70" title="Select">
          <input
            type="checkbox"
            checked={all}
            ref={(el) => { if (el) el.indeterminate = selected.size > 0 && !all; }}
            onChange={() => setSelected(all ? new Set() : new Set(rows.map((r) => r.id)))}
            className="size-4 accent-brand-600"
            aria-label="Select all"
          />
        </label>
        {selected.size === 0 ? (
          <IconBtn label="Refresh" d={I.refresh} onClick={() => startRefresh(() => router.refresh())} className={clsx(refreshing && "animate-spin")} />
        ) : isDrafts ? (
          <>
            <button type="button" onClick={() => run("discard", draftIds(sel))} className="rounded-md px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-200/70">Discard drafts</button>
            <span className="ml-1 text-sm text-slate-600">{selected.size} selected</span>
          </>
        ) : (
          <>
            {folder === "inbox" && <IconBtn label="Archive" d={I.archive} onClick={() => run("archive", sel)} />}
            {!inTrash && !inSpam && folder !== "inbox" && <IconBtn label="Move to Inbox" d={I.inbox} onClick={() => run("inbox", sel)} />}
            {inSpam ? <IconBtn label="Not spam" d={I.inbox} onClick={() => run("notspam", sel)} /> : !inTrash && <IconBtn label="Report spam" d={I.spam} onClick={() => run("spam", sel)} />}
            {inTrash ? <IconBtn label="Move out of Trash" d={I.restore} onClick={() => run("untrash", sel)} /> : <IconBtn label="Delete" d={I.trash} onClick={() => run("trash", sel)} />}
            <span className="mx-1 h-5 w-px bg-slate-200" />
            {anyUnread ? <IconBtn label="Mark as read" d={I.read} onClick={() => run("read", sel)} /> : <IconBtn label="Mark as unread" d={I.unread} onClick={() => run("unread", sel)} />}
            <span className="ml-1 text-sm text-slate-600">{selected.size} selected</span>
          </>
        )}
        <div className="ml-auto flex items-center gap-1 text-xs text-slate-600">
          {range && <span className="mr-1 hidden sm:inline">{range}</span>}
          {newerHref ? <Link href={newerHref} className="flex size-9 items-center justify-center rounded-full hover:bg-slate-200/70" aria-label="Newer"><Ico d={I.left} /></Link> : <span className="flex size-9 items-center justify-center opacity-30"><Ico d={I.left} /></span>}
          {olderHref ? <Link href={olderHref} className="flex size-9 items-center justify-center rounded-full hover:bg-slate-200/70" aria-label="Older"><Ico d={I.right} /></Link> : <span className="flex size-9 items-center justify-center opacity-30"><Ico d={I.right} /></span>}
        </div>
      </div>

      {tabs && (
        <nav className="flex border-b border-slate-200" aria-label="Inbox tabs">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={t.href}
              className={clsx(
                "flex-1 border-b-[3px] px-4 py-3 text-center text-sm font-medium sm:max-w-56 sm:text-left",
                t.active ? "border-brand-600 text-brand-700" : "border-transparent text-slate-600 hover:bg-slate-100",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      )}

      {(error || problem) && <p className="border-b border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">{error ?? problem}</p>}

      {!error && rows.length === 0 && (
        <div className="px-6 py-16 text-center text-sm text-slate-600">{folderLabel === "Search results" ? "No messages matched your search." : `No conversations in ${folderLabel}.`}</div>
      )}

      <ul>
        {rows.map((r) => (
          <li
            key={r.id}
            onClick={() => open(r)}
            className={clsx(
              "group relative flex cursor-pointer items-start gap-3 border-b border-slate-100 px-3 py-2.5 hover:z-[1] hover:shadow-[inset_1px_0_0_#dadce0,inset_-1px_0_0_#dadce0,0_1px_2px_0_rgba(60,64,67,.3),0_1px_3px_1px_rgba(60,64,67,.15)] md:items-center md:gap-1 md:py-0 md:pl-2 md:pr-4",
              selected.has(r.id) ? "bg-brand-100" : r.unread ? "bg-white" : "bg-[#f2f6fc]",
            )}
          >
            {/* Phone: avatar (tap to select). Desktop: checkbox, star, important. */}
            <button type="button" onClick={(e) => { e.stopPropagation(); toggle(r.id); }} className="md:hidden" aria-label={selected.has(r.id) ? "Unselect" : "Select"}>
              {selected.has(r.id) ? (
                <span className="flex size-10 items-center justify-center rounded-full bg-brand-600 text-white"><Ico d="M5 12l5 5 9-10" /></span>
              ) : (
                <Avatar name={r.people} />
              )}
            </button>
            <label onClick={(e) => e.stopPropagation()} className="hidden size-9 shrink-0 items-center justify-center rounded-full hover:bg-slate-200/70 md:flex">
              <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} className="size-4 accent-brand-600" aria-label="Select" />
            </label>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); run(r.starred ? "unstar" : "star", [r.id]); }}
              className={clsx("hidden size-9 shrink-0 items-center justify-center rounded-full hover:bg-slate-200/70", !isDrafts && "md:flex", r.starred ? "text-amber-400" : "text-slate-400")}
              aria-label={r.starred ? "Starred" : "Not starred"}
              title={r.starred ? "Starred" : "Not starred"}
            >
              <Ico d={I.star} filled={r.starred} />
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); run(r.important ? "unimportant" : "important", [r.id]); }}
              className={clsx("hidden size-7 shrink-0 items-center justify-center rounded-full hover:bg-slate-200/70", !isDrafts && "lg:flex", r.important ? "text-amber-500" : "text-slate-300")}
              aria-label={r.important ? "Important" : "Not important"}
              title={r.important ? "Important" : "Not important"}
            >
              <Ico d={I.important} filled={r.important} className="size-4" />
            </button>

            {/* Desktop row */}
            <div className="hidden min-w-0 flex-1 items-center gap-3 py-2.5 md:flex">
              <span className={clsx("flex w-44 shrink-0 items-center gap-1.5 truncate text-sm lg:w-52", r.unread ? "font-bold text-slate-900" : "text-slate-700")}>
                {r.draftId && <span className="shrink-0 text-red-600">Draft</span>}
                <span className="truncate">{r.people}</span>
                {opening === r.draftId && r.draftId && <span className="shrink-0 text-xs font-normal text-slate-500">Opening…</span>}
                {r.count > 1 && <span className="shrink-0 text-xs font-normal text-slate-500">{r.count}</span>}
              </span>
              <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                {r.contact && <ContactTag contact={r.contact} />}
                <span className="truncate">
                  <span className={clsx(r.unread ? "font-bold text-slate-900" : "text-slate-800")}>{r.subject}</span>
                  <span className="font-normal text-slate-500"> - {r.snippet}</span>
                </span>
              </span>
              {r.attachments && <Ico d={I.clip} className="size-4 text-slate-500" />}
              <span className={clsx("w-16 shrink-0 text-right text-xs group-hover:hidden", r.unread ? "font-bold text-slate-900" : "text-slate-600")}>{r.dateLabel}</span>
              <span className="hidden shrink-0 items-center group-hover:flex" onClick={(e) => e.stopPropagation()}>
                {isDrafts ? <IconBtn label="Discard draft" d={I.trash} onClick={() => run("discard", [r.id])} /> : <>
                {folder === "inbox" && <IconBtn label="Archive" d={I.archive} onClick={() => run("archive", [r.id])} />}
                {inTrash ? <IconBtn label="Move out of Trash" d={I.restore} onClick={() => run("untrash", [r.id])} /> : <IconBtn label="Delete" d={I.trash} onClick={() => run("trash", [r.id])} />}
                {r.unread ? <IconBtn label="Mark as read" d={I.read} onClick={() => run("read", [r.id])} /> : <IconBtn label="Mark as unread" d={I.unread} onClick={() => run("unread", [r.id])} />}
                </>}
              </span>
            </div>

            {/* Phone row */}
            <div className="min-w-0 flex-1 md:hidden">
              <div className="flex items-baseline gap-2">
                <span className={clsx("min-w-0 flex-1 truncate text-[15px]", r.unread ? "font-bold" : "text-slate-700")}>
                  {r.draftId && <span className="mr-1 text-red-600">Draft</span>}
                  {r.people}
                  {r.count > 1 && <span className="ml-1 text-xs font-normal text-slate-500">{r.count}</span>}
                </span>
                <span className={clsx("shrink-0 text-xs", r.unread ? "font-bold" : "text-slate-600")}>{r.dateLabel}</span>
              </div>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className={clsx("truncate text-sm", r.unread ? "font-bold" : "text-slate-800")}>{r.subject}</p>
                  <p className="truncate text-sm text-slate-500">{r.snippet}</p>
                  {(r.contact || r.attachments) && (
                    <div className="mt-1 flex items-center gap-2">
                      {r.contact && <ContactTag contact={r.contact} />}
                      {r.attachments && <Ico d={I.clip} className="size-4 text-slate-500" />}
                    </div>
                  )}
                </div>
                {!isDrafts && <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); run(r.starred ? "unstar" : "star", [r.id]); }}
                  className={clsx("-mr-1 p-1", r.starred ? "text-amber-400" : "text-slate-400")}
                  aria-label={r.starred ? "Starred" : "Not starred"}
                >
                  <Ico d={I.star} filled={r.starred} />
                </button>}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {draft && ctx && (
        <EmailComposer
          key={draft.draftId}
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

/** Small tag on emails from people who are CRM contacts; opens the contact. */
function ContactTag({ contact }: { contact: { id: string; name: string } }) {
  return (
    <Link
      href={`/contacts/${contact.id}`}
      onClick={(e) => e.stopPropagation()}
      title={`Open ${contact.name} in the CRM`}
      className="inline-flex shrink-0 items-center gap-1 rounded bg-brand-100 px-1.5 py-0.5 text-[11px] font-semibold text-brand-700 hover:bg-brand-200"
    >
      <Ico d={I.person} className="size-3" />
      Contact
    </Link>
  );
}

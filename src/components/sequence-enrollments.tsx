"use client";

import { APP_TIME_ZONE } from "@/lib/format";
import clsx from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { resolveTemplateRecipients } from "@/lib/actions";
import type { ContactGroup, GroupOption } from "@/lib/groups";
import { approveStep, enrollMany, enrollOne, pauseEnrollment, resumeEnrollment, skipStep, unenroll } from "@/lib/sequence-actions";
import { RecipientPicker, isTyped, type PickedContact, type PickedStage } from "./recipient-picker";

/** Same shape as EnrollmentRow in lib/sequences (kept here so this file doesn't import server code). */
export type EnrollmentView = {
  id: string;
  sequenceId: string;
  sequenceName: string;
  contactId: string;
  contactName: string;
  dealId: string | null;
  dealName: string | null;
  status: string;
  stepIndex: number;
  stepCount: number;
  nextKind: string | null;
  nextRunAt: string | null;
  enrolledAt: string;
  endedAt: string | null;
  endReason: string | null;
  lastError: string | null;
  source: string;
  senderName: string | null;
};

const STATUS: Record<string, { label: string; style: string }> = {
  active: { label: "Active", style: "bg-emerald-50 text-emerald-700" },
  paused: { label: "Paused", style: "bg-slate-100 text-slate-600" },
  approval: { label: "Needs approval", style: "bg-amber-50 text-amber-700" },
  finished: { label: "Finished", style: "bg-brand-50 text-brand-700" },
  stopped: { label: "Stopped", style: "bg-rose-50 text-rose-700" },
};
const REASON: Record<string, string> = {
  replied: "replied",
  booked: "booked a meeting",
  stage: "deal changed stage",
  won: "deal won",
  lost: "deal lost",
  manual: "removed",
  finished: "all steps done",
  error: "couldn't send",
};
const KIND_WORD: Record<string, string> = { email: "Email", sms: "Text", task: "Task" };

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: APP_TIME_ZONE, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: APP_TIME_ZONE, month: "short", day: "numeric" });

export function StatusPill({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, style: "bg-slate-100 text-slate-600" };
  return <span className={clsx("rounded-full px-2 py-0.5 text-[11px] font-semibold", s.style)}>{s.label}</span>;
}

/** "Step 2 of 4 · Next: Email Tue, Dec 9, 9:00 AM" or "Stopped Dec 8: replied". */
export function progressLine(r: EnrollmentView) {
  if (r.status === "finished" || r.status === "stopped") {
    return `${r.status === "finished" ? "Finished" : "Stopped"} ${r.endedAt ? day(r.endedAt) : ""}${r.endReason && r.endReason !== "finished" ? `: ${REASON[r.endReason] ?? r.endReason}` : ""}`;
  }
  const step = `Step ${Math.min(r.stepIndex + 1, r.stepCount)} of ${r.stepCount}`;
  if (r.status === "approval") return `${step} · ${KIND_WORD[r.nextKind ?? ""] ?? "Step"} waiting for approval`;
  if (r.status === "paused") return `${step} · paused`;
  return `${step} · Next: ${KIND_WORD[r.nextKind ?? ""] ?? "step"}${r.nextRunAt ? ` ${when(r.nextRunAt)}` : ""}`;
}

type Act = (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;

/** Pause / Resume / Approve / Skip / Remove buttons for one enrollment. */
export function EnrollmentButtons({ r, onError }: { r: EnrollmentView; onError: (e: string | null) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: Act) => {
    onError(null);
    start(async () => {
      const res = await fn(r.id);
      if (!res.ok) onError(res.error);
      router.refresh();
    });
  };
  const btn = "rounded-full border px-2.5 py-0.5 text-xs font-medium disabled:opacity-50";
  if (r.status === "finished" || r.status === "stopped") return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {r.status === "approval" && (
        <>
          <button type="button" disabled={pending} onClick={() => run(approveStep)} className={clsx(btn, "border-brand-600 bg-brand-600 text-white hover:bg-brand-700")}>Approve &amp; send</button>
          <button type="button" disabled={pending} onClick={() => run(skipStep)} className={clsx(btn, "border-slate-300 text-slate-600 hover:bg-slate-50")}>Skip step</button>
        </>
      )}
      {r.status === "active" && (
        <button type="button" disabled={pending} onClick={() => run(pauseEnrollment)} className={clsx(btn, "border-slate-300 text-slate-600 hover:bg-slate-50")}>Pause</button>
      )}
      {r.status === "paused" && (
        <button type="button" disabled={pending} onClick={() => run(resumeEnrollment)} className={clsx(btn, "border-brand-200 text-brand-700 hover:bg-brand-50")}>Resume</button>
      )}
      <button
        type="button"
        disabled={pending}
        onClick={() => confirm(`Take ${r.contactName} out of "${r.sequenceName}"? No more steps will go out.`) && run(unenroll)}
        className={clsx(btn, "border-red-200 text-red-600 hover:bg-red-50")}
      >
        Remove
      </button>
    </div>
  );
}

const FILTERS = [
  { key: "live", label: "In progress", match: (s: string) => ["active", "paused", "approval"].includes(s) },
  { key: "finished", label: "Finished", match: (s: string) => s === "finished" },
  { key: "stopped", label: "Stopped", match: (s: string) => s === "stopped" },
  { key: "all", label: "All", match: () => true },
];

/** People in a sequence, with filters, per-person controls and an Enroll button. */
export function EnrollmentList({
  sequenceId,
  rows,
  kind,
  groupOptions,
  canEnroll,
}: {
  sequenceId: string;
  rows: EnrollmentView[];
  kind: "email" | "sms";
  groupOptions?: GroupOption[];
  canEnroll: boolean;
}) {
  const [filter, setFilter] = useState("live");
  const [error, setError] = useState<string | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const f = FILTERS.find((x) => x.key === filter)!;
  const list = rows.filter((r) => f.match(r.status));
  const replied = rows.filter((r) => r.endReason === "replied").length;
  const booked = rows.filter((r) => r.endReason === "booked").length;

  return (
    <div className="card p-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">People ({rows.length})</h2>
        {rows.length > 0 && (
          <span className="text-xs text-slate-500">
            {replied} replied ({Math.round((replied / rows.length) * 100)}%) · {booked} booked a meeting
          </span>
        )}
        <button type="button" disabled={!canEnroll} onClick={() => setEnrolling((v) => !v)} className="btn-primary ml-auto rounded-full px-4 py-1 text-sm disabled:opacity-50" title={canEnroll ? undefined : "Save at least one step first"}>
          {enrolling ? "Close" : "+ Enroll contacts"}
        </button>
      </div>
      {enrolling && <EnrollPanel sequenceId={sequenceId} kind={kind} groupOptions={groupOptions} onDone={() => setEnrolling(false)} />}
      <div className="mb-2 flex flex-wrap gap-1">
        {FILTERS.map((x) => (
          <button key={x.key} type="button" onClick={() => setFilter(x.key)} className={clsx("rounded-full px-3 py-0.5 text-xs", filter === x.key ? "bg-brand-navy text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>
            {x.label} ({rows.filter((r) => x.match(r.status)).length})
          </button>
        ))}
      </div>
      {error && <p className="mb-2 text-xs text-red-600">{error}</p>}
      <ul className="divide-y divide-slate-100">
        {list.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <Link href={`/contacts/${r.contactId}`} className="font-medium text-brand-700 hover:underline">{r.contactName}</Link>
                <StatusPill status={r.status} />
                {r.source === "stage" && <span className="text-[11px] text-slate-400">auto</span>}
              </p>
              <p className="truncate text-xs text-slate-500">
                {progressLine(r)}
                {r.dealName ? ` · ${r.dealName}` : ""}
                {r.senderName ? ` · from ${r.senderName.split(" ")[0]}` : ""}
              </p>
              {r.lastError && r.status !== "finished" && <p className="text-xs text-red-600">Last try failed: {r.lastError}</p>}
            </div>
            <EnrollmentButtons r={r} onError={setError} />
          </li>
        ))}
        {list.length === 0 && <li className="py-6 text-center text-sm text-slate-400">Nobody here.</li>}
      </ul>
    </div>
  );
}

/** Pick contacts, groups or deal stages, then enroll everyone (in batches, with progress). */
function EnrollPanel({ sequenceId, kind, groupOptions, onDone }: { sequenceId: string; kind: "email" | "sms"; groupOptions?: GroupOption[]; onDone: () => void }) {
  const router = useRouter();
  const [contacts, setContacts] = useState<PickedContact[]>([]);
  const [groups, setGroups] = useState<ContactGroup[]>([]);
  const [stages, setStages] = useState<PickedStage[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [pending, start] = useTransition();

  const go = () =>
    start(async () => {
      setSkipped([]);
      setStatus("Finding people…");
      const res = await resolveTemplateRecipients(kind, contacts.filter((c) => !isTyped(c)).map((c) => c.id), groups, stages.map((s) => s.id));
      const names = new Map([...res.ready, ...res.skipped].map((p) => [p.id, p.name]));
      const skip = res.skipped.map((s) => `${s.name}: ${s.reason}`);
      let done = 0;
      for (let i = 0; i < res.ready.length; i += 20) {
        const batch = res.ready.slice(i, i + 20).map((p) => ({ contactId: p.id, dealId: p.dealId ?? null }));
        const r = await enrollMany(sequenceId, batch);
        if (!r.ok) {
          setStatus(r.error);
          return;
        }
        done += r.enrolled;
        skip.push(...r.skipped.map((s) => `${names.get(s.contactId) ?? "Contact"}: ${s.reason}`));
        setStatus(`Enrolled ${done} of ${res.ready.length}…`);
      }
      setStatus(`Enrolled ${done}.${skip.length ? ` ${skip.length} skipped.` : ""}`);
      setSkipped(skip);
      setContacts([]);
      setGroups([]);
      setStages([]);
      router.refresh();
    });

  return (
    <div className="mb-4 space-y-2 rounded-xl border border-brand-100 bg-brand-50/50 p-4">
      <RecipientPicker kind={kind} contacts={contacts} groups={groups} stages={stages} onContacts={setContacts} onGroups={setGroups} onStages={setStages} groupOptions={groupOptions} />
      <p className="text-xs text-slate-500">Type a name, or add a whole group or deal stage. People already in this sequence are skipped.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending || (!contacts.length && !groups.length && !stages.length)} onClick={go} className="btn-primary rounded-full px-4 py-1 text-sm disabled:opacity-50">
          {pending ? "Enrolling…" : "Enroll"}
        </button>
        <button type="button" onClick={onDone} className="text-sm text-slate-500 hover:underline">Done</button>
        {status && <span className="text-sm text-slate-600">{status}</span>}
      </div>
      {skipped.length > 0 && (
        <ul className="max-h-32 overflow-auto text-xs text-slate-500">
          {skipped.map((s, i) => <li key={i}>• {s}</li>)}
        </ul>
      )}
    </div>
  );
}

/** Steps waiting for someone to approve them, with a preview. Shown on the Sequences page. */
export function ApprovalQueue({ rows }: { rows: (EnrollmentView & { kind: string; subject: string; preview: string })[] }) {
  const [error, setError] = useState<string | null>(null);
  if (!rows.length) return null;
  return (
    <div className="card border-amber-200 p-5">
      <h2 className="mb-1 text-sm font-semibold text-amber-800">Waiting for your approval ({rows.length})</h2>
      <p className="mb-3 text-xs text-slate-500">These steps are set to wait for approval. Approve sends it now; Skip moves on to the next step.</p>
      {error && <p className="mb-2 text-xs text-red-600">{error}</p>}
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className="rounded-xl border border-slate-200 p-3">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">{KIND_WORD[r.kind] ?? "Step"} to</span>
              <Link href={`/contacts/${r.contactId}`} className="font-medium text-brand-700 hover:underline">{r.contactName}</Link>
              <span className="text-xs text-slate-500">
                · {r.sequenceName}, step {r.stepIndex + 1} of {r.stepCount}
              </span>
            </p>
            {r.subject && <p className="mt-1 text-sm font-medium text-slate-700">{r.subject}</p>}
            <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-sm text-slate-600">{r.preview}</p>
            <div className="mt-2">
              <EnrollmentButtons r={r} onError={setError} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Enroll this contact (or deal's contact) in a sequence, from a record page. */
export function EnrollButton({ contactId, dealId, options }: { contactId: string; dealId?: string | null; options: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!options.length) {
    return (
      <Link href="/templates/sequences?new=1" className="text-xs text-brand-700 hover:underline">
        + New sequence
      </Link>
    );
  }
  return (
    <div>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="btn-primary rounded-full px-3 py-1 text-xs">
          Enroll
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <select value={pick} onChange={(e) => setPick(e.target.value)} className="input w-44 py-1 text-xs">
            <option value="">Pick a sequence…</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <button
            type="button"
            disabled={!pick || pending}
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await enrollOne({ sequenceId: pick, contactId, dealId });
                if (!r.ok) return setError(r.error);
                setOpen(false);
                setPick("");
                router.refresh();
              })
            }
            className="btn-primary rounded-full px-3 py-1 text-xs disabled:opacity-50"
          >
            {pending ? "…" : "Enroll"}
          </button>
          <button type="button" onClick={() => setOpen(false)} className="text-xs text-slate-500 hover:underline">Cancel</button>
        </div>
      )}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

/** The list inside a record's Sequences card. */
export function RecordEnrollments({ rows }: { rows: EnrollmentView[] }) {
  const [error, setError] = useState<string | null>(null);
  const [showOld, setShowOld] = useState(false);
  const live = rows.filter((r) => ["active", "paused", "approval"].includes(r.status));
  const old = rows.filter((r) => !live.includes(r));
  const shown = showOld ? rows : live;
  return (
    <>
      {error && <p className="mb-1 text-xs text-red-600">{error}</p>}
      <ul className="space-y-2 text-sm">
        {shown.map((r) => (
          <li key={r.id} className="rounded border border-slate-200 p-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Link href={`/templates/sequences?id=${r.sequenceId}`} className="min-w-0 flex-1 truncate font-medium text-brand-700 hover:underline">{r.sequenceName}</Link>
              <StatusPill status={r.status} />
            </div>
            <p className="mb-1 text-xs text-slate-500">{progressLine(r)}</p>
            {r.lastError && live.includes(r) && <p className="mb-1 text-xs text-red-600">Last try failed: {r.lastError}</p>}
            <EnrollmentButtons r={r} onError={setError} />
          </li>
        ))}
        {shown.length === 0 && <li className="text-slate-400">Not in a sequence.</li>}
      </ul>
      {old.length > 0 && (
        <button type="button" onClick={() => setShowOld((v) => !v)} className="mt-2 text-xs text-brand-700 hover:underline">
          {showOld ? "Hide past sequences" : `Show past sequences (${old.length})`}
        </button>
      )}
    </>
  );
}

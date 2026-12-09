import clsx from "clsx";
import Link from "next/link";
import { SequenceEditor } from "@/components/sequence-editor";
import { ApprovalQueue, EnrollmentList } from "@/components/sequence-enrollments";
import { TemplatesTabs } from "@/components/templates-tabs";
import { getContactOptions, toGroupOptions } from "@/lib/contact-options";
import { getStages, getUsers, listTemplates } from "@/lib/queries";
import { DEFAULT_SETTINGS, readSettings } from "@/lib/sequence-schedule";
import { approvalQueue, getSequenceSteps, listEnrollments, listSequences, stepStats } from "@/lib/sequences";

const KIND_ICON: Record<string, string> = { email: "✉", sms: "💬", task: "☑" };

/** Templates > Sequences: the list on the left, the selected sequence (steps, settings, people) on the right. */
export async function SequencesView({ searchParams }: { searchParams: { id?: string; new?: string; show?: string } }) {
  const { id, new: isNew } = searchParams;
  const [list, stages, users, emailTemplates, smsTemplates, lists] = await Promise.all([
    listSequences(),
    getStages(),
    getUsers(),
    listTemplates("email"),
    listTemplates("sms"),
    getContactOptions(),
  ]);
  const selected = id ? list.find((s) => s.id === id) : undefined;
  const editing = !!selected || isNew === "1";
  const [steps, stats, people, queue] = await Promise.all([
    selected ? getSequenceSteps(selected.id) : [],
    selected ? stepStats(selected.id) : {},
    selected ? listEnrollments({ sequenceId: selected.id }) : [],
    editing ? [] : approvalQueue(),
  ]);
  const awaiting = list.reduce((n, s) => n + s.approval, 0);

  return (
    <div className="mx-auto max-w-6xl p-4">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold">Sequences</h1>
        <TemplatesTabs current="sequences" />
        <Link href="/templates/sequences?new=1" className="btn-primary ml-auto rounded-full px-4">+ New sequence</Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="space-y-3">
          {awaiting > 0 && (
            <Link href="/templates/sequences" className="block rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-800 hover:bg-amber-100">
              {awaiting} step{awaiting > 1 ? "s" : ""} waiting for your approval →
            </Link>
          )}
          <ul className="card divide-y divide-slate-100">
            {list.map((s) => (
              <li key={s.id}>
                <Link href={`/templates/sequences?id=${s.id}`} className={clsx("block px-4 py-3 hover:bg-slate-50", s.id === id && "bg-brand-50")}>
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 truncate text-sm font-medium">{s.name}</p>
                    <span className={clsx("rounded-full px-2 py-0.5 text-[11px] font-semibold", s.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500")}>{s.active ? "On" : "Off"}</span>
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                    <span title="Steps" className="tracking-widest">{s.kinds.map((k) => KIND_ICON[k] ?? "•").join("")}</span>
                    <span>{s.stepCount} step{s.stepCount === 1 ? "" : "s"}</span>
                    <span>· {s.live} in progress</span>
                    {s.triggerStageIds.length > 0 && <span>· auto-enroll</span>}
                  </p>
                </Link>
              </li>
            ))}
            {list.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-400">No sequences yet.</li>}
          </ul>
        </aside>

        <section className="min-w-0 space-y-4">
          {editing ? (
            <>
              <SequenceEditor
                key={selected?.id ?? "new"}
                sequence={
                  selected
                    ? {
                        id: selected.id,
                        name: selected.name,
                        description: selected.description,
                        active: selected.active,
                        triggerStageIds: selected.triggerStageIds,
                        senderId: selected.senderId,
                        settings: readSettings(selected.settings),
                      }
                    : null
                }
                steps={steps.map((s) => ({
                  id: s.id,
                  kind: s.kind as "email" | "sms" | "task",
                  delayDays: s.delayDays,
                  delayHours: s.delayHours,
                  sameThread: s.sameThread,
                  subject: s.subject,
                  body: s.body,
                  templateId: s.templateId,
                  taskType: s.taskType,
                  taskPriority: s.taskPriority,
                  approval: s.approval,
                }))}
                defaults={DEFAULT_SETTINGS}
                stats={stats}
                stages={stages.map((s) => ({ id: s.id, label: s.label }))}
                users={users.filter((u) => u.joinedAt || u.gmailRefreshToken).map((u) => ({ id: u.id, name: u.name, gmail: !!u.gmailRefreshToken }))}
                templates={[
                  ...emailTemplates.map((t) => ({ id: t.id, kind: "email" as const, name: t.name, subject: t.subject, body: t.body })),
                  ...smsTemplates.map((t) => ({ id: t.id, kind: "sms" as const, name: t.name, subject: null, body: t.body })),
                ]}
              />
              {selected && <EnrollmentList sequenceId={selected.id} rows={people} kind={steps.some((s) => s.kind === "email") ? "email" : "sms"} groupOptions={toGroupOptions(lists)} canEnroll={steps.length > 0} />}
            </>
          ) : (
            <>
              <ApprovalQueue rows={queue} />
              <div className="card space-y-3 px-6 py-8 text-sm text-slate-600">
                <p className="text-base font-semibold text-slate-800">Automatic follow-ups</p>
                <p>
                  A sequence is a series of emails, texts and tasks that go out to one contact over days or weeks, from your own Gmail and Quo number, so each one looks
                  like a normal message from you.
                </p>
                <ul className="list-disc space-y-1 pl-5">
                  <li>Enroll people by hand from a contact or deal, or automatically when their deal enters a stage.</li>
                  <li>Steps wait the days you choose and only go out inside your send window (business days, skipping statutory holidays if you tick that).</li>
                  <li>It stops on its own when they reply by email or text, book a meeting, or their deal moves on.</li>
                  <li>Any step can wait for your approval first, and you can pause or remove anyone at any time.</li>
                </ul>
                <p>
                  <Link href="/templates/sequences?new=1" className="font-semibold text-brand-700 hover:underline">Make your first sequence →</Link>
                </p>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

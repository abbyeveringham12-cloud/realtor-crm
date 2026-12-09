import Link from "next/link";
import clsx from "clsx";
import { TaskCheckbox } from "@/components/task-checkbox";
import { dateTime, fullName, relative } from "@/lib/format";
import { openTasks } from "@/lib/queries";
import { currentUser } from "@/lib/session";
import { recordContext } from "@/lib/record-context";
import { NewTaskButton } from "@/components/new-task-button";
import { EditTaskButton } from "@/components/edit-task-button";
import { toTimelineItems } from "@/lib/timeline";

export const dynamic = "force-dynamic";

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ mine?: string }> }) {
  const { mine } = await searchParams;
  const me = await currentUser();
  const [tasks, ctx] = await Promise.all([openTasks(mine === "1" ? me?.id : undefined), recordContext({ contact: null, deals: [] })]);
  const now = Date.now();
  return (
    <div className="mx-auto max-w-4xl p-4">
      <div className="mb-3 flex items-center gap-3">
        <h1 className="text-lg font-semibold">Tasks</h1>
        <span className="text-sm text-slate-500">{tasks.length} open</span>
        <Link href={mine === "1" ? "/tasks" : "/tasks?mine=1"} className="ml-auto text-sm text-brand-700 hover:underline">
          {mine === "1" ? "Show everyone's" : "Show only mine"}
        </Link>
        <NewTaskButton ctx={ctx} />
      </div>
      <ul className="card divide-y divide-slate-100">
        {tasks.map(({ task, contactFirst, contactLast, contactEmail, dealName }) => {
          const overdue = task.dueAt && task.dueAt.getTime() < now;
          return (
            <li key={task.id} className="flex items-center gap-3 px-4 py-3">
              <TaskCheckbox id={task.id} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  {task.priority === "high" && <span className="size-2 shrink-0 rounded-full bg-red-500" title="High priority" aria-label="High priority" />}
                  {task.subject || task.body}
                </p>
                <p className="text-xs text-slate-500">
                  {task.contactId && (
                    <Link href={`/contacts/${task.contactId}`} className="hover:underline">
                      {fullName({ firstName: contactFirst, lastName: contactLast, email: contactEmail })}
                    </Link>
                  )}
                  {task.dealId && dealName && (
                    <>
                      {task.contactId && " · "}
                      <Link href={`/deals/${task.dealId}`} className="hover:underline">{dealName}</Link>
                    </>
                  )}
                </p>
              </div>
              <span className={clsx("text-xs", overdue ? "font-medium text-red-600" : "text-slate-500")} title={dateTime(task.dueAt)}>
                {task.dueAt ? relative(task.dueAt) : "No due date"}
              </span>
              <EditTaskButton
                task={toTimelineItems([{ activity: task, ownerName: null }])[0]!}
                ctx={ctx}
                contactName={task.contactId ? fullName({ firstName: contactFirst, lastName: contactLast, email: contactEmail }) : null}
                dealName={dealName}
              />
            </li>
          );
        })}
        {tasks.length === 0 && <li className="py-10 text-center text-sm text-slate-400">Nothing to do. Nice.</li>}
      </ul>
    </div>
  );
}

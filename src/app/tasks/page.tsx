import Link from "next/link";
import { brand } from "@brand";
import clsx from "clsx";
import { TaskCheckbox } from "@/components/task-checkbox";
import { dateTime, fullName, relative } from "@/lib/format";
import { openTasks } from "@/lib/queries";
import { currentUser, isAdmin } from "@/lib/session";
import { recordContext } from "@/lib/record-context";
import { NewTaskButton } from "@/components/new-task-button";
import { EditTaskButton } from "@/components/edit-task-button";
import { toTimelineItems } from "@/lib/timeline";

export const dynamic = "force-dynamic";

type When = "today" | "overdue" | "upcoming" | "all";
const WHEN: { key: When; label: string }[] = [
  { key: "today", label: "Today's Tasks" },
  { key: "overdue", label: "Overdue" },
  { key: "upcoming", label: "Upcoming" },
  { key: "all", label: "All open" },
];

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ all?: string; when?: string }> }) {
  const { all, when: whenParam } = await searchParams;
  const when: When = WHEN.some((w) => w.key === whenParam) ? (whenParam as When) : "today";
  const me = await currentUser();
  // Everyone sees only their own tasks. Admins can switch to the whole team's with ?all=1.
  const admin = isAdmin(me);
  const team = admin && all === "1";
  const [allTasks, ctx] = await Promise.all([
    team ? openTasks() : openTasks(me?.id ?? "00000000-0000-0000-0000-000000000000"),
    recordContext({ contact: null, deals: [] }),
  ]);
  const now = Date.now();
  // End of today in the CRM's time zone (tasks due before this count as today's).
  const endOfToday = (() => {
    const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: brand.timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    const p = Object.fromEntries(fmt.formatToParts(new Date(now)).map((x) => [x.type, x.value]));
    const secsIntoDay = Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second);
    return now + (86_400 - secsIntoDay) * 1000;
  })();
  const bucket = (t: (typeof allTasks)[number]): Exclude<When, "all"> | null => {
    const due = t.task.dueAt?.getTime();
    if (due === undefined) return null;
    if (due < now) return "overdue";
    return due < endOfToday ? "today" : "upcoming";
  };
  const counts = { today: 0, overdue: 0, upcoming: 0, all: allTasks.length } as Record<When, number>;
  for (const t of allTasks) {
    const b = bucket(t);
    if (b) counts[b]++;
  }
  // "Today" also shows anything overdue, like a follow-up desk would.
  const tasks = when === "all" ? allTasks : allTasks.filter((t) => bucket(t) === when || (when === "today" && bucket(t) === "overdue"));
  const tabHref = (w: When) => {
    const qs = new URLSearchParams();
    if (w !== "today") qs.set("when", w);
    if (team) qs.set("all", "1");
    const q = qs.toString();
    return `/tasks${q ? `?${q}` : ""}`;
  };
  return (
    <div className="mx-auto max-w-4xl p-3 md:p-4">
      <div className="mb-4 flex flex-wrap items-center gap-x-5 border-b border-slate-200">
        {WHEN.map((w) => (
          <Link key={w.key} href={tabHref(w.key)} className={when === w.key ? "subtab-on" : "subtab"}>
            {w.label}
            <span className={clsx("ml-1.5 text-xs", w.key === "overdue" && counts.overdue ? "text-red-600" : "text-slate-400")}>{counts[w.key]}</span>
          </Link>
        ))}
        <span className="ml-auto flex items-center gap-3 py-1.5">
          {admin && (
            <Link href={team ? `/tasks${when !== "today" ? `?when=${when}` : ""}` : `/tasks?all=1${when !== "today" ? `&when=${when}` : ""}`} className="btn-secondary">
              {team ? "Show only mine" : "All team"}
            </Link>
          )}
          <NewTaskButton ctx={ctx} />
        </span>
      </div>
      <ul className="card divide-y divide-slate-100">
        {tasks.map(({ task, contactFirst, contactLast, contactEmail, dealName, ownerName }) => {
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
                  {team && <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{ownerName ?? "Unassigned"}</span>}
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
        {tasks.length === 0 && <li className="py-12 text-center text-sm text-slate-500">No tasks found, nice work!</li>}
      </ul>
    </div>
  );
}

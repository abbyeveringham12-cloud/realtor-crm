import { DashboardBanner } from "@/components/dashboard-banner";
import { DashboardTop } from "@/components/dashboard-top";
import { dashboardStats, openTasks } from "@/lib/queries";
import { fullName, relative } from "@/lib/format";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const me = await currentUser();
  // Open tasks is the signed-in person's own count (an unknown user gets a count of nobody's).
  const myId = me?.id ?? "00000000-0000-0000-0000-000000000000";
  const [{ byStage, totals }, myTasks] = await Promise.all([dashboardStats(myId), openTasks(myId)]);
  const now = Date.now();
  // Top 5 of my open tasks: openTasks already sorts high priority first, then soonest due.
  const tasks = myTasks.slice(0, 5).map(({ task, contactFirst, contactLast, contactEmail, dealName }) => ({
    id: task.id,
    title: task.subject || task.body || "Task",
    about: [task.contactId ? fullName({ firstName: contactFirst, lastName: contactLast, email: contactEmail }) : null, dealName].filter(Boolean).join(" · ") || null,
    due: task.dueAt ? relative(task.dueAt) : "No due date",
    overdue: !!task.dueAt && task.dueAt.getTime() < now,
    high: task.priority === "high",
    href: task.dealId ? `/deals/${task.dealId}` : task.contactId ? `/contacts/${task.contactId}` : "/tasks",
  }));
  const taskSummary = `${totals?.openTasks ?? 0} open · ${totals?.overdueTasks ?? 0} overdue`;
  const open = byStage.filter((s) => s.kind === "open" && !s.hidden);
  const won = byStage.filter((s) => s.kind === "won").reduce((n, s) => n + s.count, 0);
  const stats = [
    { label: "Contacts", value: totals?.contacts ?? 0, href: "/contacts" },
    { label: "Open deals", value: open.reduce((n, s) => n + s.count, 0), href: "/deals" },
    { label: "Closed deals", value: won, href: "/deals/won" },
  ];
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <h1 className="text-[22px] font-bold">Dashboard</h1>
      <DashboardBanner />
      <DashboardTop stats={stats} tasks={tasks} taskSummary={taskSummary} />
    </div>
  );
}

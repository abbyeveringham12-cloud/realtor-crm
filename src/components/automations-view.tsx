import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { ACTION_LABEL, recentAutomationRuns } from "@/lib/automations";
import { APP_TIME_ZONE } from "@/lib/format";
import { PIPELINES, pipelineKey, pipelineLabel } from "@/lib/pipelines";
import { getStages, listTemplates } from "@/lib/queries";
import { AutomationsEditor, type AutomationRule } from "./automations-editor";
import { TemplatesTabs } from "./templates-tabs";

/** Templates > Automations: when a deal moves into a stage, add a task or send an email or text, by itself. */
export async function AutomationsView() {
  const [stages, rules, dealRows, emailTpls, smsTpls, runs] = await Promise.all([
    getStages(),
    db.select().from(schema.automations).orderBy(asc(schema.automations.createdAt)),
    db.select({ id: schema.deals.id, name: schema.deals.name }).from(schema.deals).orderBy(asc(schema.deals.name)),
    listTemplates("email"),
    listTemplates("sms"),
    recentAutomationRuns(20),
  ]);
  const ruleName = new Map(rules.map((r) => [r.id, r.name || ACTION_LABEL[r.action] || "Automation"]));
  // Stages from every board tab (Buyers, Sellers, NDAs), labelled with their tab.
  const tabOrder = (k: string | null) => PIPELINES.findIndex((x) => x.key === pipelineKey(k));
  const stageList = [...stages]
    .sort((a, b) => tabOrder(a.pipeline) - tabOrder(b.pipeline) || a.position - b.position)
    .map((s) => ({ id: s.id, label: `${pipelineLabel(s.pipeline)}: ${s.label}` }));
  const stageName = new Map(stageList.map((s) => [s.id, s.label]));
  return (
    <div className="mx-auto max-w-4xl p-4">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-[22px] font-bold">Automations</h1>
        <TemplatesTabs current="automations" />
      </div>
      <p className="mb-4 text-sm text-slate-600">
        When a deal moves into a stage, the CRM can add a task, or send the deal&apos;s contact an email or a text, all by itself. Each automation runs once per deal and stage.
        Emails and texts go out from the deal owner&apos;s Gmail and Quo number. Use merge fields like {"{first_name}"} and {"{deal_name}"} in titles and messages.
      </p>
      <AutomationsEditor
        stages={stageList}
        deals={dealRows}
        emailTemplates={emailTpls.map((t) => ({ id: t.id, name: t.name }))}
        smsTemplates={smsTpls.map((t) => ({ id: t.id, name: t.name }))}
        rules={rules.map(
          (r): AutomationRule => ({
            id: r.id,
            name: r.name ?? "",
            active: r.active,
            stageId: r.stageId ?? "",
            dealId: r.dealId ?? "",
            action: r.action as AutomationRule["action"],
            templateId: r.templateId ?? "",
            subject: r.subject ?? "",
            body: r.body ?? "",
            taskType: r.taskType,
            priority: r.priority,
            dueDays: r.dueDays,
            dueTime: r.dueTime,
            calendar: r.calendar ?? "",
          }),
        )}
      />
      {runs.length > 0 && (
        <section className="card mt-6 p-4">
          <h2 className="mb-2 text-sm font-semibold">Recent runs</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5">
                <span className={r.status === "failed" ? "font-medium text-red-600" : r.status === "skipped" ? "text-slate-500" : "text-emerald-700"}>
                  {r.status === "done" ? "Done" : r.status === "failed" ? "Failed" : r.status === "skipped" ? "Skipped" : "Running"}
                </span>
                <a href={`/deals/${r.dealId}`} className="font-medium hover:underline">{r.dealName}</a>
                <span className="text-slate-500">→ {stageName.get(r.stageId) ?? "stage"}</span>
                <span className="text-slate-500">{ruleName.get(r.automationId) ?? "Automation"}</span>
                {r.detail && <span className="text-xs text-slate-500">{r.detail}</span>}
                <span className="ml-auto text-xs text-slate-400">{r.at.toLocaleString("en-US", { timeZone: APP_TIME_ZONE, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

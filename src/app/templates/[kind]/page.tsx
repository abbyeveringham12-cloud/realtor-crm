import clsx from "clsx";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TemplateEditor } from "@/components/template-editor";
import { htmlToText } from "@/lib/html";
import { isContactGroup, typedContact } from "@/lib/groups";
import { getContactOptions, toGroupOptions } from "@/lib/contact-options";
import { getContactsByIds, getStages, listTemplates } from "@/lib/queries";
import { sequencesByTemplate } from "@/lib/sequences";
import { AutomationsView } from "@/components/automations-view";
import { SequencesView } from "@/components/sequences-view";
import { TemplatesTabs } from "@/components/templates-tabs";

export const dynamic = "force-dynamic";

const KINDS = { email: "Email templates", sms: "Text templates" } as const;

export default async function TemplatesPage({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string }>;
  searchParams: Promise<{ id?: string; new?: string; q?: string; show?: string }>;
}) {
  const { kind } = await params;
  if (kind === "sequences") return <SequencesView searchParams={await searchParams} />;
  if (kind === "automations") return <AutomationsView />;
  if (kind !== "email" && kind !== "sms") notFound();
  const { id, new: isNew, q } = await searchParams;
  const [all, usedIn] = await Promise.all([listTemplates(kind), sequencesByTemplate()]);
  const list = q ? all.filter((t) => `${t.name} ${t.subject ?? ""}`.toLowerCase().includes(q.toLowerCase())) : all;
  const selected = id ? all.find((t) => t.id === id) : undefined;
  const editing = !!selected || isNew === "1";
  const saved = selected?.recipients;
  const [savedContacts, allStages, lists] = await Promise.all([
    saved?.contactIds?.length ? getContactsByIds(saved.contactIds) : [],
    saved?.stages?.length ? getStages() : [],
    getContactOptions(),
  ]);
  const initialRecipients = {
    contacts: [
      ...savedContacts.map((c) => ({ id: c.id, name: c.name, detail: kind === "email" ? c.email : c.phone })),
      ...(kind === "email" ? (saved?.emails ?? []).map(typedContact) : []),
    ],
    groups: (saved?.groups ?? []).filter(isContactGroup),
    stages: (saved?.stages ?? []).flatMap((sid) => {
      const st = allStages.find((x) => x.id === sid);
      return st ? [{ id: st.id, label: st.label }] : [];
    }),
  };

  return (
    <div className="mx-auto max-w-6xl p-4">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-[22px] font-bold">{KINDS[kind]}</h1>
        <TemplatesTabs current={kind} />
        <Link href={`/templates/${kind}?new=1`} className="btn-primary ml-auto rounded-full px-4">+ New template</Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <aside className="space-y-3">
          <form>
            <input name="q" defaultValue={q} placeholder="Search templates" className="w-full rounded-full border border-slate-300 bg-white px-4 py-1.5 text-sm outline-none focus:border-brand-500" />
          </form>
          <ul className="card divide-y divide-slate-100">
            {list.map((t) => (
              <li key={t.id}>
                <Link href={`/templates/${kind}?id=${t.id}`} className={clsx("block px-4 py-3 hover:bg-slate-50", t.id === id && "bg-brand-50")}>
                  <p className="text-sm font-medium">{t.name}</p>
                  <p className="line-clamp-2 text-xs text-slate-500">{kind === "email" ? (t.subject || htmlToText(t.body)) : t.body}</p>
                  {usedIn[t.id] && (
                    <p className="mt-1 text-[11px] font-medium text-brand-600">
                      In sequence{usedIn[t.id]!.length > 1 ? "s" : ""}: {usedIn[t.id]!.map((x) => x.name).join(", ")}
                    </p>
                  )}
                </Link>
              </li>
            ))}
            {list.length === 0 && (
              <li className="px-4 py-8 text-center text-sm text-slate-400">{all.length ? "No matches." : "No templates yet."}</li>
            )}
          </ul>
        </aside>

        <section>
          {selected && usedIn[selected.id] && (
            <p className="mb-3 rounded-xl border border-brand-100 bg-brand-50 px-4 py-2 text-sm text-slate-700">
              Used in {usedIn[selected.id]!.map((x, i) => (
                <span key={x.id}>{i ? ", " : ""}<Link href={`/templates/sequences?id=${x.id}`} className="font-medium text-brand-700 hover:underline">{x.name}</Link></span>
              ))}. Sequence steps keep their own copy, so changes here don&apos;t change emails already in a sequence.
            </p>
          )}
          {editing ? (
            <TemplateEditor
              groupOptions={toGroupOptions(lists)}
              key={selected?.id ?? "new"}
              kind={kind}
              template={selected ? { id: selected.id, name: selected.name, subject: selected.subject, body: selected.body, cc: selected.cc } : null}
              initialRecipients={initialRecipients}
            />
          ) : (
            <div className="card px-6 py-16 text-center text-sm text-slate-500">
              <p className="text-base font-medium text-slate-700">Pick a template on the left, or make a new one.</p>
              <p className="mt-2">
                Use fields like <code className="rounded bg-slate-100 px-1">{"{first_name}"}</code> and they fill in with the contact&apos;s details when you use the template.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

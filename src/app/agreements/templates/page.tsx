import { APP_TIME_ZONE } from "@/lib/format";
import Link from "next/link";
import clsx from "clsx";
import { AgreementTemplateEditor } from "@/components/agreement-template-editor";
import { deleteAgreementTemplate, duplicateAgreementTemplate, saveAgreementTemplate } from "@/lib/agreement-actions";
import { AGREEMENT_FIELDS } from "@/lib/agreement-fields";
import { listAgreementTemplates } from "@/lib/agreements";

export const dynamic = "force-dynamic";

/** Agreement templates: the standard wording, with {fields} filled in per owner when sending. */
export default async function AgreementTemplatesPage({ searchParams }: { searchParams: Promise<{ id?: string; new?: string; saved?: string }> }) {
  const { id, new: isNew, saved } = await searchParams;
  const templates = await listAgreementTemplates();
  const selected = isNew ? null : (templates.find((t) => t.id === id) ?? templates[0] ?? null);

  return (
    <div className="mx-auto max-w-[1300px] p-4">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/agreements" className="text-sm text-brand-700 hover:underline">← Agreements</Link>
        <h1 className="text-lg font-semibold">Agreement templates</h1>
        <Link href="/agreements/templates?new=1" className="btn-primary ml-auto rounded-full px-4">+ New template</Link>
      </div>
      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <ul className="card divide-y divide-slate-100">
            {templates.map((t) => (
              <li key={t.id}>
                <Link href={`/agreements/templates?id=${t.id}`} className={clsx("block px-4 py-3 text-sm hover:bg-slate-50", selected?.id === t.id && "bg-brand-50 font-semibold text-brand-700")}>
                  {t.name}
                  <span className="block text-xs font-normal text-slate-500">Updated {new Date(t.updatedAt).toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE, month: "short", day: "numeric", year: "numeric" })}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="card p-4 text-sm">
            <h2 className="mb-1 font-semibold">Fields you can use</h2>
            <p className="mb-2 text-xs text-slate-500">Type these anywhere in the text. They&apos;re filled in for each signer when you send.</p>
            <ul className="space-y-1 text-xs">
              {AGREEMENT_FIELDS.map((f) => (
                <li key={f.key}>
                  <code className="rounded bg-slate-100 px-1 text-brand-700">{`{${f.key}}`}</code> {f.label}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-slate-500">The signature lines are added automatically at the end, so don&apos;t type them in.</p>
          </div>
        </aside>
        <section className="min-w-0">
          {saved && <p className="mb-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Saved. New agreements will use this wording. Agreements already sent don&apos;t change.</p>}
          <form action={saveAgreementTemplate} className="space-y-3" key={selected?.id ?? "new"}>
            <AgreementTemplateEditor id={selected?.id ?? null} name={selected?.name ?? ""} body={selected?.body ?? ""} />
          </form>
          {selected && (
            <div className="mt-3 flex flex-wrap gap-2">
              <form action={duplicateAgreementTemplate.bind(null, selected.id)}>
                <button className="btn-secondary rounded-full px-4">Duplicate</button>
              </form>
              <Link href={`/agreements/new?template=${selected.id}`} className="btn-secondary rounded-full px-4">Use for a deal…</Link>
              {templates.length > 1 && (
                <form action={deleteAgreementTemplate.bind(null, selected.id)} className="ml-auto">
                  <button className="btn-danger rounded-full px-4">Delete template</button>
                </form>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

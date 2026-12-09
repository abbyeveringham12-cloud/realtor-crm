import Link from "next/link";
import { dateTime, fullName } from "@/lib/format";
import { search } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = (await searchParams).q?.trim() ?? "";
  const results = q ? await search(q) : { contacts: [], deals: [], activities: [] };
  return (
    <div className="mx-auto max-w-3xl p-4">
      <h1 className="mb-4 text-lg font-semibold">{q ? <>Results for &ldquo;{q}&rdquo;</> : "Search"}</h1>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-2 text-sm font-semibold">Contacts ({results.contacts.length})</h2>
          <ul className="space-y-2 text-sm">
            {results.contacts.map((c) => (
              <li key={c.id}>
                <Link href={`/contacts/${c.id}`} className="font-medium text-brand-700 hover:underline">{fullName(c)}</Link>
                <p className="text-xs text-slate-500">{[c.email, c.phone].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
            {q && results.contacts.length === 0 && <li className="text-slate-400">No contacts.</li>}
          </ul>
        </section>
        <section className="card p-4">
          <h2 className="mb-2 text-sm font-semibold">Deals ({results.deals.length})</h2>
          <ul className="space-y-2 text-sm">
            {results.deals.map((d) => (
              <li key={d.id}>
                <Link href={`/deals/${d.id}`} className="font-medium text-brand-700 hover:underline">{d.name}</Link>
                <p className="text-xs text-slate-500">{d.stageLabel}</p>
              </li>
            ))}
            {q && results.deals.length === 0 && <li className="text-slate-400">No deals.</li>}
          </ul>
        </section>
      </div>
      {q && (
        <section className="card mt-4 p-4">
          <h2 className="mb-2 text-sm font-semibold">Activity ({results.activities.length})</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {results.activities.map((a) => {
              const who = a.contactId ? fullName({ firstName: a.contactFirst, lastName: a.contactLast, email: a.contactEmail }) : a.participantPhone;
              const href = a.contactId ? `/contacts/${a.contactId}` : a.dealId ? `/deals/${a.dealId}` : null;
              return (
                <li key={a.id} className="py-2">
                  <div className="flex items-baseline gap-2">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">{a.type === "sms" ? "text" : a.type}</span>
                    {href ? (
                      <Link href={href} className="font-medium text-brand-700 hover:underline">{who || a.dealName}</Link>
                    ) : (
                      <span className="font-medium">{who ?? "Unknown"}</span>
                    )}
                    {a.dealName && a.contactId && <span className="text-xs text-slate-400">{a.dealName}</span>}
                    <time suppressHydrationWarning className="ml-auto shrink-0 text-xs text-slate-400">{dateTime(a.occurredAt.toISOString())}</time>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-slate-600">{a.subject ? <strong className="font-medium">{a.subject} </strong> : null}{a.body}</p>
                </li>
              );
            })}
            {results.activities.length === 0 && <li className="text-slate-400">No notes, texts, calls or emails mention this.</li>}
          </ul>
        </section>
      )}
    </div>
  );
}

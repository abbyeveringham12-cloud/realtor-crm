import { APP_TIME_ZONE } from "@/lib/format";
import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { STATUS_LABEL, STATUS_STYLE } from "@/lib/agreements";
import { fullName } from "@/lib/format";

export const dynamic = "force-dynamic";

const FILTERS = ["draft", "review", "sent", "completed", "declined", "cancelled", "voided", "expired"] as const;

/** Every agreement sent for e-signature, newest first. */
export default async function AgreementsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const a = schema.agreements;
  const rows = await db
    .select({
      id: a.id,
      title: a.title,
      reference: a.reference,
      status: a.status,
      sentAt: a.sentAt,
      completedAt: a.completedAt,
      dealId: a.dealId,
      dealName: schema.deals.name,
      contact: schema.contacts,
      signers: sql<string>`(select string_agg(s.name, ', ' order by s.position) from agreement_signers s where s.agreement_id = ${a.id})`,
      signed: sql<number>`(select count(*)::int from agreement_signers s where s.agreement_id = ${a.id} and s.signed_at is not null)`,
      total: sql<number>`(select count(*)::int from agreement_signers s where s.agreement_id = ${a.id})`,
    })
    .from(a)
    .leftJoin(schema.deals, eq(a.dealId, schema.deals.id))
    .leftJoin(schema.contacts, eq(a.contactId, schema.contacts.id))
    .where(status && (FILTERS as readonly string[]).includes(status) ? eq(a.status, status) : undefined)
    .orderBy(desc(a.sentAt))
    .limit(500);
  const day = (d: Date) => new Date(d).toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE, month: "short", day: "numeric", year: "numeric" });

  return (
    <div className="mx-auto max-w-[1200px] space-y-4 px-4 pb-6 pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold">Agreements</h1>
        <div className="flex flex-wrap gap-1 text-sm">
          {["", ...FILTERS].map((s) => (
            <Link key={s || "all"} href={s ? `/agreements?status=${s}` : "/agreements"} className={`rounded-full px-3 py-1 ${(status ?? "") === s ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {s ? STATUS_LABEL[s] : "All"}
            </Link>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          <Link href="/agreements/templates" className="btn-secondary rounded-full px-4">Templates</Link>
          <Link href="/agreements/new" className="btn-primary rounded-full px-4">+ Send agreement</Link>
        </div>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Agreement</th>
              <th className="px-4 py-2">Signers</th>
              <th className="px-4 py-2">Deal</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2">Sent</th>
              <th className="px-4 py-2">Signed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="px-4 py-2">
                  <Link href={`/agreements/${r.id}`} className="font-medium text-brand-700 hover:underline">{r.title}</Link>
                  <p className="text-xs text-slate-500">{r.reference}</p>
                </td>
                <td className="px-4 py-2">{r.signers ?? (r.contact ? fullName(r.contact) : "—")}</td>
                <td className="px-4 py-2">{r.dealId ? <Link href={`/deals/${r.dealId}`} className="hover:underline">{r.dealName}</Link> : "—"}</td>
                <td className="px-4 py-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[r.status] ?? ""}`}>{STATUS_LABEL[r.status] ?? r.status}</span>
                  {r.status === "sent" && <span className="ml-1 text-xs text-slate-500">{r.signed}/{r.total}</span>}
                </td>
                <td className="px-4 py-2 whitespace-nowrap">{day(r.sentAt)}</td>
                <td className="px-4 py-2 whitespace-nowrap">{r.completedAt ? day(r.completedAt) : "—"}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                  No agreements yet. Open a deal and click <b>Send agreement</b>.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

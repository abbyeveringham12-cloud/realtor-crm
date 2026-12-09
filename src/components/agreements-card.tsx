import { APP_TIME_ZONE } from "@/lib/format";
import Link from "next/link";
import { agreementsFor, STATUS_LABEL, STATUS_STYLE } from "@/lib/agreements";

/** Agreements sent from a deal or contact, with a button to send a new one. Right column of record pages. */
export async function AgreementsCard({ dealId, contactId }: { dealId?: string; contactId?: string }) {
  const rows = await agreementsFor(dealId ? { dealId } : { contactId });
  const newHref = dealId ? `/agreements/new?deal=${dealId}` : `/agreements/new?contact=${contactId}`;
  return (
    <div className="card p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Agreements</h2>
        <Link href={newHref} className="btn-primary rounded-full px-3 py-1 text-xs">Send agreement</Link>
      </div>
      {rows.length ? (
        <ul className="space-y-2 text-sm">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/agreements/${r.id}`} className="font-medium text-brand-700 hover:underline">{r.title}</Link>
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                <span className={`rounded-full px-2 py-0.5 font-medium ${STATUS_STYLE[r.status] ?? ""}`}>{STATUS_LABEL[r.status] ?? r.status}</span>
                {r.status === "sent" && <span>{r.signed} of {r.signers} signed</span>}
                <span>{new Date(r.completedAt ?? r.sentAt).toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE, month: "short", day: "numeric" })}</span>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-400">No agreements yet.</p>
      )}
    </div>
  );
}

import Link from "next/link";
import { LEAD_STATUSES, leadStatusLabel } from "@/components/contact-form";
import { getContactOptions, toGroupOptions } from "@/lib/contact-options";
import { HScroll } from "@/components/h-scroll";
import { GroupsSelect } from "@/components/groups-select";
import { ActionMenu, FilterMenu, InlineSelect } from "@/components/menu";
import { fullName, hubspotDate, initials } from "@/lib/format";
import { DATE_WINDOWS, getUsers, listContacts } from "@/lib/queries";
import { LiveSearch } from "@/components/live-search";
import { InlineText } from "@/components/inline-text";

export const dynamic = "force-dynamic";

type SP = { q?: string; owner?: string; created?: string; activity?: string; status?: string; source?: string; group?: string; page?: string; per?: string };

const STATUS_OPTIONS = LEAD_STATUSES.map((s) => ({ value: s, label: leadStatusLabel(s) }));

export default async function ContactsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const [{ rows, count, page, pageSize }, users, lists] = await Promise.all([
    listContacts({ ...sp, page: Number(sp.page) || 1, per: Number(sp.per) || 25 }),
    getUsers(),
    getContactOptions(),
  ]);
  const SOURCE_OPTIONS = lists.leadSources.map((s) => ({ value: s.value, label: s.label }));
  const GROUP_OPTIONS = toGroupOptions(lists);
  const pages = Math.max(1, Math.ceil(count / pageSize));

  /** Same URL with some params changed; changing a filter goes back to page 1. */
  const href = (patch: Partial<SP>) => {
    const next: Record<string, string | undefined> = { ...sp, page: undefined, ...patch };
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]).toString();
    return `/contacts${qs ? `?${qs}` : ""}`;
  };
  const opts = (key: keyof SP, list: { value: string; label: string }[], noneLabel?: string) => [
    { label: "Any", href: href({ [key]: undefined }), active: !sp[key] },
    ...list.map((o) => ({ label: o.label, href: href({ [key]: o.value }), active: sp[key] === o.value })),
    ...(noneLabel ? [{ label: noneLabel, href: href({ [key]: "none" }), active: sp[key] === "none" }] : []),
  ];
  const windows = Object.entries(DATE_WINDOWS).map(([value, w]) => ({ value, label: w.label }));
  const filtered = !!(sp.q || sp.owner || sp.created || sp.activity || sp.status || sp.source || sp.group);

  return (
    <div className="flex min-h-full flex-col p-4">
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-xl font-semibold">Contacts</h1>
        <span className="text-sm text-slate-500">{count.toLocaleString()} records</span>
        <div className="ml-auto">
          <ActionMenu
            label="Add contacts"
            items={[
              { label: "Create new contact", href: "/contacts/new" },
              { label: "Create deal", href: "/deals/new" },
            ]}
          />
        </div>
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-3 py-2">
          <form action="/contacts" className="flex items-center">
            {Object.entries(sp).map(([k, v]) => (k !== "q" && k !== "page" && v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
            <LiveSearch defaultValue={sp.q ?? ""} placeholder="Search name, email, phone, address, city" className="w-72 rounded-full border border-slate-300 px-4 py-1.5 text-sm outline-none focus:border-brand-500" />
          </form>
          <FilterMenu
            label="Contact owner"
            options={opts("owner", users.map((u) => ({ value: u.id, label: u.name })), "Unassigned")}
          />
          <FilterMenu label="Create date" options={opts("created", windows)} />
          <FilterMenu label="Last activity date" options={opts("activity", windows)} />
          <FilterMenu label="Lead status" options={opts("status", STATUS_OPTIONS, "No status")} />
          <FilterMenu label="Lead source" options={opts("source", SOURCE_OPTIONS, "No source")} />
          <FilterMenu label="Groups" options={opts("group", GROUP_OPTIONS, "No group")} />
          {filtered && (
            <Link href="/contacts" className="text-sm text-brand-700 hover:underline">
              Clear filters
            </Link>
          )}
        </div>

        <HScroll>
          <table className="w-full min-w-[1680px] text-sm">
            <thead className="border-b border-slate-200 text-left text-slate-600">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-normal">
                <th>Name</th>
                <th>First Name</th>
                <th>Last Name</th>
                <th>Email</th>
                <th>Address</th>
                <th>City</th>
                <th>Phone Number</th>
                <th>Lead Status</th>
                <th>Message</th>
                <th>Lead source</th>
                <th>Groups</th>
                <th>Create Date ↓</th>
                <th>First Deal Created Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.map(({ contact: c, firstDeal }) => {
                const name = fullName(c);
                return (
                  <tr key={c.id} className="group hover:bg-slate-50 [&>td]:max-w-[240px] [&>td]:px-3 [&>td]:py-2">
                    <td className="whitespace-nowrap">
                      <Link href={`/contacts/${c.id}`} className="flex items-center gap-2 font-medium text-[#06403f] hover:underline">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">
                          {initials(name)}
                        </span>
                        <span className="truncate">{name}</span>
                      </Link>
                    </td>
                    <td><InlineText contactId={c.id} field="firstName" value={c.firstName} /></td>
                    <td><InlineText contactId={c.id} field="lastName" value={c.lastName} /></td>
                    <td><InlineText contactId={c.id} field="email" value={c.email} link="mailto" /></td>
                    <td><InlineText contactId={c.id} field="address" value={c.address} /></td>
                    <td><InlineText contactId={c.id} field="city" value={c.city} /></td>
                    <td className="whitespace-nowrap"><InlineText contactId={c.id} field="phone" value={c.phone} link="tel" /></td>
                    <td className="min-w-[150px]">
                      <InlineSelect contactId={c.id} field="leadStatus" value={c.leadStatus} options={STATUS_OPTIONS} />
                    </td>
                    <td><InlineText contactId={c.id} field="message" value={c.message} /></td>
                    <td className="min-w-[150px]">
                      <InlineSelect contactId={c.id} field="leadSource" value={c.leadSource} options={SOURCE_OPTIONS} />
                    </td>
                    <td className="min-w-[170px]">
                      <GroupsSelect contactId={c.id} value={c.groups} options={GROUP_OPTIONS} />
                    </td>
                    <td className="whitespace-nowrap">{hubspotDate(c.createdAt)}</td>
                    <td className="whitespace-nowrap">{hubspotDate(firstDeal)}</td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={13} className="py-10 text-center text-slate-400">No contacts match.</td>
                </tr>
              )}
            </tbody>
          </table>
        </HScroll>
      </div>

      <nav className="mt-3 flex flex-wrap items-center justify-center gap-1 text-sm">
        {page > 1 ? <Link href={href({ page: String(page - 1) })} className="px-2 py-1 font-medium">‹ Prev</Link> : <span className="px-2 py-1 text-slate-400">‹ Prev</span>}
        {pageList(page, pages).map((p, i) =>
          p === null ? (
            <span key={`gap${i}`} className="px-1 text-slate-400">…</span>
          ) : (
            <Link key={p} href={href({ page: String(p) })} className={p === page ? "rounded-md border border-slate-400 px-2 py-0.5 font-semibold" : "px-2 py-1 font-medium hover:underline"}>
              {p}
            </Link>
          ),
        )}
        {page < pages ? <Link href={href({ page: String(page + 1) })} className="px-2 py-1 font-medium">Next ›</Link> : <span className="px-2 py-1 text-slate-400">Next ›</span>}
        <div className="ml-3">
          <FilterMenu
            label={`${pageSize} per page`}
            options={[25, 50, 100].map((n) => ({ label: `${n} per page`, href: href({ per: String(n) }), active: false }))}
          />
        </div>
      </nav>
    </div>
  );
}

/** 1 2 3 … 11 style page links. */
function pageList(page: number, pages: number): (number | null)[] {
  if (pages <= 11) return Array.from({ length: pages }, (_, i) => i + 1);
  const set = new Set([1, 2, pages - 1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1]! > 1) out.push(null);
    out.push(p);
  });
  return out;
}

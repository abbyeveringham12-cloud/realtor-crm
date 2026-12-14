import Link from "next/link";
import { leadStatusLabel } from "@/components/contact-form";
import { AddOptionButton } from "@/components/options-editor";
import { PeopleFiltersPanel } from "@/components/people-filters-panel";
import { FILTER_PARAMS, filterCount, NONE, parsePeopleFilters } from "@/lib/people-filters";
import { PIPELINES, pipelineLabel } from "@/lib/pipelines";
import { getContactOptions, toGroupOptions } from "@/lib/contact-options";
import { HScroll } from "@/components/h-scroll";
import { GroupsSelect } from "@/components/groups-select";
import { ActionMenu, FilterMenu, InlineSelect } from "@/components/menu";
import { fullName, hubspotDate } from "@/lib/format";
import { Avatar } from "@/components/avatar";
import { emailAvatarUrl } from "@/lib/avatar-url";
import { DATE_WINDOWS, getStages, getUsers, listContacts } from "@/lib/queries";
import { LiveSearch } from "@/components/live-search";
import { InlineText } from "@/components/inline-text";
import { Icon, type IconName } from "@/components/nav-icons";
import clsx from "clsx";

export const dynamic = "force-dynamic";

type SP = { q?: string; owner?: string; created?: string; activity?: string; status?: string; source?: string; group?: string; page?: string; per?: string } & Partial<Record<(typeof FILTER_PARAMS)[number], string>>;


export default async function ContactsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const filters = parsePeopleFilters(sp);
  const [{ rows, count, page, pageSize }, users, lists, dealStages] = await Promise.all([
    listContacts({ ...sp, page: Number(sp.page) || 1, per: Number(sp.per) || 25, filters }),
    getUsers(),
    getContactOptions(),
    getStages(),
  ]);
  const SOURCE_OPTIONS = lists.leadSources.map((s) => ({ value: s.value, label: s.label }));
  const GROUP_OPTIONS = toGroupOptions(lists);
  const STATUS_OPTIONS = lists.stages.map((s) => ({ value: s.value, label: leadStatusLabel(s.value) }));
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
  const filtered = !!(sp.q || sp.owner || sp.created || sp.activity || sp.status || sp.source || sp.group || filterCount(filters));

  // Saved-list rail, like a follow-up CRM's smart lists: each is just a filter on this page.
  const savedLists: { label: string; icon: IconName; href: string; active: boolean }[] = [
    { label: "All people", icon: "people", href: "/contacts", active: !filtered },
    { label: "New leads", icon: "spark", href: "/contacts?created=7d", active: sp.created === "7d" && !sp.group && !sp.activity },
    { label: "Recently contacted", icon: "clock", href: "/contacts?activity=7d", active: sp.activity === "7d" && !sp.group && !sp.created },
    ...GROUP_OPTIONS.map((g) => ({ label: g.label, icon: "folder" as IconName, href: `/contacts?group=${encodeURIComponent(g.value)}`, active: sp.group === g.value && !sp.created && !sp.activity })),
  ];
  const current = savedLists.find((l) => l.active);
  const title = current?.label === "All people" ? "All People" : current?.label ?? "Filtered people";

  return (
    <div className="mx-auto flex min-h-full max-w-[1600px] gap-3 p-3 md:p-4">
      <nav className="card hidden w-52 shrink-0 self-start p-1.5 lg:block" aria-label="Lists">
        <p className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Lists</p>
        {savedLists.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className={clsx(
              "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm",
              l.active ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-600 hover:bg-brand-50 hover:text-brand-700",
            )}
          >
            <Icon name={l.icon} />
            <span className="truncate">{l.label}</span>
          </Link>
        ))}
      </nav>

      <div className="card flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-2">
          <div className="flex items-center gap-2">
            <Icon name="people" className="size-5 text-slate-500" />
            <h1 className="text-[22px] font-bold leading-tight">{title}</h1>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/contacts/new" className="btn-primary rounded-full px-4">
              <Icon name="plus" />
              Add person
            </Link>
            <ActionMenu
              label="More"
              items={[
                { label: "Create deal", href: "/deals/new" },
              ]}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 pb-3">
          <span className="text-sm text-slate-500">
            Showing <b className="text-[#1d2833]">{count.toLocaleString()}</b> {count === 1 ? "person" : "people"}
          </span>
          <form action="/contacts" className="flex items-center">
            {Object.entries(sp).map(([k, v]) => (k !== "q" && k !== "page" && v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
            <LiveSearch defaultValue={sp.q ?? ""} placeholder="Search name, email, phone, address, city" className="w-72 rounded-full border border-slate-300 px-4 py-1.5 text-sm outline-none focus:border-brand-500" />
          </form>
          <PeopleFiltersPanel
            value={filters}
            tagOptions={GROUP_OPTIONS}
            stageOptions={[...dealStages].sort((a, b) => PIPELINES.findIndex((p) => p.key === a.pipeline) - PIPELINES.findIndex((p) => p.key === b.pipeline) || a.position - b.position).map((s) => ({ value: s.id, label: `${pipelineLabel(s.pipeline)} - ${s.label}` }))}
            sourceOptions={[{ value: NONE, label: "<unspecified>" }, ...SOURCE_OPTIONS]}
            baseParams={Object.fromEntries(Object.entries(sp).filter(([k]) => !(FILTER_PARAMS as readonly string[]).includes(k)))}
          />
          <FilterMenu
            label="Assigned to"
            options={opts("owner", users.map((u) => ({ value: u.id, label: u.name })), "Unassigned")}
          />
          <FilterMenu label="Created" options={opts("created", windows)} />
          <FilterMenu label="Last activity" options={opts("activity", windows)} />
          <span className="flex items-center gap-0.5">
            <FilterMenu label="Stage" options={opts("status", STATUS_OPTIONS, "No stage")} />
            <AddOptionButton kind="lead_status" options={lists.stages} editable={lists.editable} />
          </span>
          <span className="flex items-center gap-0.5">
            <FilterMenu label="Source" options={opts("source", SOURCE_OPTIONS, "No source")} />
            <AddOptionButton kind="lead_source" options={lists.leadSources} editable={lists.editable} />
          </span>
          <span className="flex items-center gap-0.5">
            <FilterMenu label="Tags" options={opts("group", GROUP_OPTIONS, "No tags")} />
            <AddOptionButton kind="group" options={lists.groups} editable={lists.editable} />
          </span>
          {filtered && (
            <Link href="/contacts" className="text-sm text-brand-700 hover:underline">
              Clear filters
            </Link>
          )}
        </div>

        <HScroll>
          <table className="w-full min-w-[1680px] text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                <th>Name</th>
                <th>First Name</th>
                <th>Last Name</th>
                <th>Email</th>
                <th>Address</th>
                <th>City</th>
                <th>Phone</th>
                <th>Stage</th>
                <th>Message</th>
                <th>Source</th>
                <th>Tags</th>
                <th>Created ↓</th>
                <th>First deal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.map(({ contact: c, firstDeal }) => {
                const name = fullName(c);
                return (
                  <tr key={c.id} className="group hover:bg-slate-50 [&>td]:max-w-[240px] [&>td]:px-3 [&>td]:py-2">
                    <td className="whitespace-nowrap">
                      <Link href={`/contacts/${c.id}`} className="flex items-center gap-2.5 font-semibold text-brand-700 hover:underline">
                        <Avatar name={name} src={emailAvatarUrl(c.email)} size={30} />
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
                  <td colSpan={13} className="py-14 text-center text-slate-500">
                    <Icon name="people" className="mx-auto mb-1.5 size-10 text-slate-400" />
                    <p className="font-semibold text-[#1d2833]">{filtered ? "No people match" : "No people yet"}</p>
                    {!filtered && (
                      <Link href="/contacts/new" className="btn-primary mt-3">
                        <Icon name="plus" />
                        Add person
                      </Link>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </HScroll>

      <nav className="flex flex-wrap items-center justify-center gap-1 border-t border-slate-200 py-3 text-sm">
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


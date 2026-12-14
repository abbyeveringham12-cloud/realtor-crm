import { InboxList } from "@/components/inbox/inbox-list";
import { CATEGORIES, categoryOf, folderOf, hasGmailModifyAccess, listThreads, PAGE_SIZE } from "@/lib/gmail-inbox";
import { listDate } from "@/lib/inbox-format";
import { currentUser } from "@/lib/session";
import { recordContext } from "@/lib/record-context";

export const dynamic = "force-dynamic";

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ f?: string; c?: string; q?: string; p?: string; prev?: string }> }) {
  const sp = await searchParams;
  const me = await currentUser();
  if (!me) return null;
  const folder = folderOf(sp.f);
  const q = sp.q?.trim() || undefined;
  const category = categoryOf(sp.c);
  const showTabs = folder.key === "inbox" && !q;
  const prev = sp.prev ? sp.prev.split(",") : [];
  let data: Awaited<ReturnType<typeof listThreads>> | null = null;
  let error: string | null = null;
  try {
    data = await listThreads(me, { folder: folder.key, category: category.key, q, pageToken: sp.p || undefined });
  } catch (e) {
    error = e instanceof Error ? e.message : "Couldn't load your Gmail";
  }
  const base = new URLSearchParams();
  if (folder.key !== "inbox") base.set("f", folder.key);
  if (showTabs && category.key !== "primary") base.set("c", category.key);
  if (q) base.set("q", q);
  const href = (p: string | null, prevList: string[]) => {
    const u = new URLSearchParams(base);
    if (p && p !== "0") u.set("p", p);
    if (prevList.length) u.set("prev", prevList.join(","));
    return `/inbox${u.size ? `?${u}` : ""}`;
  };
  const start = prev.length * PAGE_SIZE;
  const ctx = folder.key === "drafts" ? await recordContext({ contact: null, deals: [] }) : undefined;
  const rows = (data?.rows ?? []).map((r) => ({ ...r, dateLabel: listDate(r.date) }));
  return (
    <InboxList
      key={`${folder.key}|${category.key}|${q}|${sp.p}`}
      tabs={showTabs ? CATEGORIES.map((c) => ({ key: c.key, label: c.label, href: c.key === "primary" ? "/inbox" : `/inbox?c=${c.key}`, active: c.key === category.key })) : null}
      rows={rows}
      ctx={ctx}
      folder={folder.key}
      folderLabel={q ? "Search results" : folder.label}
      threadQuery={base.toString()}
      canModify={hasGmailModifyAccess(me)}
      error={error}
      range={rows.length ? `${start + 1}–${start + rows.length}` : null}
      newerHref={prev.length ? href(prev[prev.length - 1] || null, prev.slice(0, -1)) : null}
      olderHref={data?.nextPageToken ? href(data.nextPageToken, [...prev, sp.p || "0"]) : null}
    />
  );
}

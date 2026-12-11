import { Suspense } from "react";
import { InboxSidebar } from "@/components/inbox/inbox-sidebar";
import { InboxTopBar } from "@/components/inbox/inbox-top-bar";
import { FOLDERS, folderCounts, hasGmailModifyAccess } from "@/lib/gmail-inbox";
import { hasGmailReadAccess } from "@/lib/gmail";
import { recordContext } from "@/lib/record-context";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Gmail-style inbox: the signed-in user's own Gmail, read live. */
export default async function InboxLayout({ children }: { children: React.ReactNode }) {
  const me = await currentUser();
  if (!me) return null;
  if (!hasGmailReadAccess(me)) {
    return (
      <div className="mx-auto max-w-lg p-6">
        <div className="card space-y-3 p-6 text-sm">
          <h1 className="text-lg font-semibold">Inbox</h1>
          <p>{me.gmailRefreshToken ? "The CRM needs permission to read your Gmail to show your inbox." : "Connect your Gmail to see your inbox here."}</p>
          <a href="/api/gmail/connect?back=/inbox" className="btn-primary rounded-full px-5 py-2">{me.gmailRefreshToken ? "Reconnect Google" : "Connect Gmail"}</a>
        </div>
      </div>
    );
  }
  const [counts, ctx] = await Promise.all([folderCounts(me).catch(() => ({}) as Record<string, number>), recordContext({ contact: null, deals: [] })]);
  const folders = FOLDERS.map((f) => ({ key: f.key, label: f.label, count: (counts as Record<string, number | undefined>)[f.key] ?? 0 }));
  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] bg-[#f6f8fc] md:min-h-[calc(100dvh-3rem)]">
      <Suspense>
        <InboxSidebar folders={folders} ctx={ctx} />
      </Suspense>
      <div className="min-w-0 flex-1 md:py-3 md:pr-4">
        {!hasGmailModifyAccess(me) && (
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 bg-amber-50 px-4 py-2 text-sm text-amber-900 md:rounded-xl">
            <span>To archive, delete, star and mark emails as read from here, give the CRM one more Gmail permission.</span>
            <a href="/api/gmail/connect?back=/inbox" className="font-semibold text-brand-700 underline">Reconnect Google</a>
          </div>
        )}
        <div className="min-h-full bg-white md:rounded-2xl">
          <Suspense>
            <InboxTopBar folders={folders} />
          </Suspense>
          {children}
        </div>
      </div>
    </div>
  );
}

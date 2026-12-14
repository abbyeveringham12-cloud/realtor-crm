import { desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ThreadView } from "@/components/inbox/thread-view";
import { db, schema } from "@/db";
import { folderOf, getThread, hasGmailModifyAccess, modifyThreads } from "@/lib/gmail-inbox";
import { messageDate, quoteHeader } from "@/lib/inbox-format";
import { recordContext } from "@/lib/record-context";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function InboxThreadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string; c?: string; q?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const me = await currentUser();
  if (!me) return null;
  if (!/^[A-Za-z0-9]+$/.test(id)) notFound();
  const canModify = hasGmailModifyAccess(me);
  let thread;
  try {
    thread = await getThread(me, id);
  } catch (e) {
    return <p className="p-6 text-sm text-red-700">{e instanceof Error ? e.message : "Couldn't open this email"}</p>;
  }
  // Opening a conversation marks it read, like Gmail.
  if (canModify && thread.messages.some((m) => m.unread)) await modifyThreads(me, [id], [], ["UNREAD"]).catch(() => null);

  const contact = thread.contact ? await db.query.contacts.findFirst({ where: eq(schema.contacts.id, thread.contact.id) }) : null;
  const deals = contact
    ? await db.select({ id: schema.deals.id, name: schema.deals.name }).from(schema.deals).where(eq(schema.deals.contactId, contact.id)).orderBy(desc(schema.deals.updatedAt)).limit(20)
    : [];
  const ctx = await recordContext({ contact: contact ?? null, deals });
  const back = new URLSearchParams();
  const folder = folderOf(sp.f);
  if (folder.key !== "inbox") back.set("f", folder.key);
  if (folder.key === "inbox" && sp.c && !sp.q) back.set("c", sp.c);
  if (sp.q) back.set("q", sp.q);

  return (
    <ThreadView
      key={id}
      thread={{
        ...thread,
        messages: thread.messages.map((m) => ({ ...m, dateLabel: messageDate(m.date), quoteLine: quoteHeader(m.date, m.from.replace(/</g, "&lt;").replace(/>/g, "&gt;")) })),
      }}
      backHref={`/inbox${back.size ? `?${back}` : ""}`}
      folder={folder.key}
      canModify={canModify}
      ctx={ctx}
      me={{ email: (me.gmailAddress ?? me.email).toLowerCase() }}
    />
  );
}

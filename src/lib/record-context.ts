import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { RecordContext } from "@/components/record-context";
import { db, schema } from "@/db";
import { fullName } from "@/lib/format";
import { getUsers, listTemplates } from "@/lib/queries";
import { quoConfigured } from "@/lib/quo-api";
import { currentUser } from "@/lib/session";

/** Everything the activity composers on a contact or deal page need. Never exposes tokens. */
export async function recordContext(opts: {
  contact: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone?: string | null;
    city?: string | null;
  } | null;
  deals: { id: string; name: string }[];
  dealId?: string | null;
}): Promise<RecordContext> {
  const [me, users, queues, emailTemplates, smsTemplates] = await Promise.all([
    currentUser(),
    getUsers(),
    db
      .selectDistinct({ queue: schema.activities.queue })
      .from(schema.activities)
      .where(and(eq(schema.activities.type, "task"), isNotNull(schema.activities.queue)))
      .orderBy(sql`1`)
      .limit(50),
    listTemplates("email"),
    listTemplates("sms"),
  ]);
  const c = opts.contact;
  const dealName = opts.dealId ? opts.deals.find((d) => d.id === opts.dealId)?.name : opts.deals[0]?.name;
  return {
    me: { id: me?.id ?? "", name: me?.name ?? "" },
    users: users.map((u) => ({ id: u.id, name: u.name })),
    queues: queues.map((q) => q.queue!).filter(Boolean),
    gmail: {
      connected: !!me?.gmailRefreshToken,
      address: me?.gmailAddress ?? me?.email ?? null,
      signature: me?.emailSignature ?? null,
    },
    contact: opts.contact
      ? { id: opts.contact.id, name: fullName(opts.contact), email: opts.contact.email, phone: opts.contact.phone ?? null }
      : null,
    deals: opts.deals,
    dealId: opts.dealId ?? null,
    smsTemplates: smsTemplates.map((t) => ({ id: t.id, name: t.name, body: t.body })),
    quoReady: quoConfigured(),
    emailTemplates: emailTemplates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body, cc: t.cc })),
    merge: {
      first_name: c?.firstName,
      last_name: c?.lastName,
      full_name: c ? [c.firstName, c.lastName].filter(Boolean).join(" ") : null,
      email: c?.email,
      phone: c?.phone,
      city: c?.city,
      deal_name: dealName,
      my_first_name: me?.name?.split(/\s+/)[0],
      my_name: me?.name,
    },
  };
}

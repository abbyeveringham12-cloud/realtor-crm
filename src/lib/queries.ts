import { and, arrayContains, asc, inArray, desc, eq, gte, ilike, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { isMissingTable } from "@/lib/contact-options";
import { fullName } from "@/lib/format";
import { isActive, NONE, type PeopleFilters } from "@/lib/people-filters";
import { CLOSED_CATEGORIES, closedCategory, type ClosedCategoryKey } from "@/lib/goals";

const { contacts, deals, stages, activities, users } = schema;

export async function getStages() {
  return db.select().from(stages).orderBy(asc(stages.position));
}

export async function getUsers() {
  return db.select().from(users).orderBy(asc(users.name));
}

export type BoardDeal = Awaited<ReturnType<typeof getBoardDeals>>[number];

/** Deals for the board, with the fields a tile shows. */
export type DealFilters = {
  ownerId?: string;
  q?: string;
  propertyType?: string;
  /** Minimum bedrooms ("3" means 3 or more). */
  beds?: number;
  baths?: number;
  parking?: boolean;
  furnishing?: string;
  /** "inbound", "outbound", or "none" for deals with no deal type yet. */
  dealType?: string;
  /** Only deals in a won stage. */
  wonOnly?: boolean;
  /** Projected revenue window: deals whose range overlaps it. */
  revenueFrom?: number;
  revenueTo?: number;
  /** Only deals created in [createdFrom, createdTo). */
  createdFrom?: Date;
  createdTo?: Date;
};

export async function getBoardDeals(filters: DealFilters = {}) {
  const lastContacted = sql<Date | null>`(
    select max(a.occurred_at) from ${activities} a
    where (a.deal_id = ${deals.id} or (${deals.contactId} is not null and a.contact_id = ${deals.contactId}))
      and a.type in ('call','email','meeting')
  )`;
  const nextTaskDue = sql<Date | null>`(
    select min(a.due_at) from ${activities} a
    where (a.deal_id = ${deals.id} or (${deals.contactId} is not null and a.contact_id = ${deals.contactId}))
      and a.type = 'task' and a.completed_at is null
  )`;
  const conds = [];
  if (filters.ownerId) conds.push(eq(deals.ownerId, filters.ownerId));
  if (filters.createdFrom) conds.push(sql`${deals.createdAt} >= ${filters.createdFrom.toISOString()}`);
  if (filters.createdTo) conds.push(sql`${deals.createdAt} < ${filters.createdTo.toISOString()}`);
  if (filters.propertyType) conds.push(sql`${deals.propertyType} = ${filters.propertyType}`);
  if (filters.beds) conds.push(gte(deals.bedrooms, filters.beds));
  if (filters.baths) conds.push(gte(deals.bathrooms, filters.baths));
  if (filters.parking !== undefined) conds.push(eq(deals.parking, filters.parking));
  if (filters.furnishing) conds.push(sql`${deals.furnishing} = ${filters.furnishing}`);
  if (filters.wonOnly) conds.push(sql`${deals.stageId} in (select id from ${stages} where kind = 'won')`);
  if (filters.dealType === "none") conds.push(isNull(deals.dealType));
  else if (filters.dealType) conds.push(sql`${deals.dealType} = ${filters.dealType}`);
  // A deal with only one end of the range set is treated as that single figure.
  const revLow = sql`coalesce(${deals.revenueMin}, ${deals.revenueMax})`;
  const revHigh = sql`coalesce(${deals.revenueMax}, ${deals.revenueMin})`;
  if (filters.revenueFrom !== undefined) conds.push(sql`${revHigh} >= ${filters.revenueFrom}`);
  if (filters.revenueTo !== undefined) conds.push(sql`${revLow} <= ${filters.revenueTo}`);
  if (filters.q) {
    const like = `%${filters.q}%`;
    conds.push(
      or(
        ilike(deals.name, like),
        ilike(deals.address, like),
        ilike(contacts.email, like),
        ilike(contacts.phone, like),
        ilike(contacts.firstName, like),
        ilike(contacts.lastName, like),
      ),
    );
  }
  return db
    .select({
      id: deals.id,
      name: deals.name,
      stageId: deals.stageId,
      dealType: deals.dealType,
      revenueMin: deals.revenueMin,
      revenueMax: deals.revenueMax,
      propertyType: deals.propertyType,
      bedrooms: deals.bedrooms,
      bathrooms: deals.bathrooms,
      address: deals.address,
      stageEnteredAt: deals.stageEnteredAt,
      sortOrder: deals.sortOrder,
      createdAt: deals.createdAt,
      ownerName: users.name,
      contactId: contacts.id,
      contactFirst: contacts.firstName,
      contactLast: contacts.lastName,
      contactEmail: contacts.email,
      lastContacted,
      nextTaskDue,
      price: deals.price,
      closeDate: deals.closeDate,
      ownerId: deals.ownerId,
      ownerHasPhoto: sql<boolean>`(${users.photoData} is not null)`,
      ownerGooglePhoto: users.googlePhotoUrl,
      ownerUpdatedAt: users.updatedAt,
      /** Other people on the deal (deal_contacts), for the card's avatars. */
      extraPeople: sql<{ firstName: string | null; lastName: string | null; email: string | null }[] | null>`(
        select json_agg(json_build_object('firstName', c.first_name, 'lastName', c.last_name, 'email', c.email) order by dc.created_at)
        from deal_contacts dc join contacts c on c.id = dc.contact_id
        where dc.deal_id = ${deals.id} and dc.contact_id is distinct from ${deals.contactId}
      )`,
    })
    .from(deals)
    .leftJoin(contacts, eq(deals.contactId, contacts.id))
    .leftJoin(users, eq(deals.ownerId, users.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(deals.sortOrder), desc(deals.createdAt));
}

export async function getDeal(id: string) {
  const [row] = await db
    .select({ deal: deals, contact: contacts, stage: stages, owner: users })
    .from(deals)
    .leftJoin(contacts, eq(deals.contactId, contacts.id))
    .innerJoin(stages, eq(deals.stageId, stages.id))
    .leftJoin(users, eq(deals.ownerId, users.id))
    .where(eq(deals.id, id));
  return row ?? null;
}

export async function getStageHistory(dealId: string) {
  return db
    .select({ id: schema.stageHistory.id, label: stages.label, enteredAt: schema.stageHistory.enteredAt, exitedAt: schema.stageHistory.exitedAt })
    .from(schema.stageHistory)
    .innerJoin(stages, eq(schema.stageHistory.stageId, stages.id))
    .where(eq(schema.stageHistory.dealId, dealId))
    .orderBy(desc(schema.stageHistory.enteredAt));
}

export async function getContact(id: string) {
  const [row] = await db
    .select({ contact: contacts, owner: users })
    .from(contacts)
    .leftJoin(users, eq(contacts.ownerId, users.id))
    .where(eq(contacts.id, id));
  return row ?? null;
}

export async function getContactDeals(contactId: string) {
  const q = (alsoExtra: boolean) =>
    db
      .select({ id: deals.id, name: deals.name, stageLabel: stages.label, stageKind: stages.kind, revenueMin: deals.revenueMin, revenueMax: deals.revenueMax })
      .from(deals)
      .innerJoin(stages, eq(deals.stageId, stages.id))
      .where(
        alsoExtra
          ? or(eq(deals.contactId, contactId), sql`${deals.id} in (select deal_id from deal_contacts where contact_id = ${contactId})`)
          : eq(deals.contactId, contactId),
      )
      .orderBy(desc(deals.createdAt));
  try {
    return await q(true);
  } catch (e) {
    if (isMissingTable(e)) return q(false);
    throw e;
  }
}

/** The extra contacts on a deal (not the main one), in the order they were added. */
export async function getDealContacts(dealId: string, mainContactId: string | null) {
  try {
    const rows = await db
      .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.email, phone: contacts.phone })
      .from(schema.dealContacts)
      .innerJoin(contacts, eq(schema.dealContacts.contactId, contacts.id))
      .where(eq(schema.dealContacts.dealId, dealId))
      .orderBy(asc(schema.dealContacts.createdAt));
    return rows.filter((r) => r.id !== mainContactId);
  } catch (e) {
    if (isMissingTable(e)) return [];
    throw e;
  }
}

/** Timeline for a record. For a deal we also include its contact's activities, like HubSpot does. */
export async function getTimeline(opts: { dealId?: string; contactId?: string | null }) {
  const conds = [];
  if (opts.dealId) conds.push(eq(activities.dealId, opts.dealId));
  if (opts.contactId) conds.push(eq(activities.contactId, opts.contactId));
  if (!conds.length) return [];
  return db
    .select({ activity: activities, ownerName: users.name })
    .from(activities)
    .leftJoin(users, eq(activities.ownerId, users.id))
    .where(or(...conds))
    .orderBy(desc(activities.occurredAt))
    .limit(300);
}

export type ContactListOpts = {
  q?: string;
  owner?: string;
  created?: string;
  activity?: string;
  status?: string;
  source?: string;
  group?: string;
  page?: number;
  per?: number;
  /** The Filters panel (Tags / Deal stage / Source rules). */
  filters?: PeopleFilters;
};

/** Window presets used by the Create date and Last activity date filters. */
export const DATE_WINDOWS: Record<string, { label: string; days: number }> = {
  today: { label: "Today", days: 1 },
  "7d": { label: "Last 7 days", days: 7 },
  "30d": { label: "Last 30 days", days: 30 },
  "90d": { label: "Last 90 days", days: 90 },
  "365d": { label: "Last 12 months", days: 365 },
};

export async function listContacts(opts: ContactListOpts) {
  const pageSize = [25, 50, 100].includes(opts.per ?? 0) ? opts.per! : 25;
  const page = Math.max(1, opts.page ?? 1);
  const lastActivity = sql<Date | null>`(select max(a.occurred_at) from ${activities} a where a.contact_id = ${contacts.id} and a.type <> 'task')`;
  const firstDeal = sql<Date | null>`(select min(d.created_at) from ${deals} d where d.contact_id = ${contacts.id})`;
  const since = (key?: string) => {
    const w = key ? DATE_WINDOWS[key] : undefined;
    return w ? new Date(Date.now() - w.days * 86_400_000) : null;
  };
  const conds = [];
  if (opts.q) {
    const like = `%${opts.q}%`;
    const digits = opts.q.replace(/\D/g, "");
    conds.push(
      or(
        ilike(contacts.firstName, like),
        ilike(contacts.lastName, like),
        ilike(contacts.email, like),
        ilike(contacts.phone, like),
        ilike(contacts.address, like),
        ilike(contacts.city, like),
        ilike(contacts.message, like),
        digits.length >= 4 ? ilike(contacts.phoneNormalized, `%${digits}%`) : undefined,
        sql`(${contacts.firstName} || ' ' || ${contacts.lastName}) ilike ${like}`,
      ),
    );
  }
  if (opts.owner === "none") conds.push(isNull(contacts.ownerId));
  else if (opts.owner) conds.push(eq(contacts.ownerId, opts.owner));
  const createdSince = since(opts.created);
  if (createdSince) conds.push(sql`${contacts.createdAt} >= ${createdSince.toISOString()}`);
  const activitySince = since(opts.activity);
  if (activitySince) conds.push(sql`${lastActivity} >= ${activitySince.toISOString()}`);
  if (opts.status === "none") conds.push(isNull(contacts.leadStatus));
  else if (opts.status) conds.push(eq(contacts.leadStatus, opts.status));
  if (opts.source === "none") conds.push(isNull(contacts.leadSource));
  else if (opts.source) conds.push(eq(contacts.leadSource, opts.source));
  if (opts.group === "none") conds.push(sql`cardinality(${contacts.groups}) = 0`);
  else if (opts.group) conds.push(arrayContains(contacts.groups, [opts.group]));
  // Filters panel: every rule must match.
  for (const r of (opts.filters?.rules ?? []).filter(isActive)) {
    if (r.field === "tags") {
      const tagArr = sql`array[${sql.join(r.values.map((t) => sql`${t}`), sql`, `)}]::text[]`;
      if (r.mode === "notempty") conds.push(sql`cardinality(${contacts.groups}) > 0`);
      else if (r.mode === "empty") conds.push(sql`cardinality(${contacts.groups}) = 0`);
      else if (r.mode === "any") conds.push(sql`${contacts.groups} && ${tagArr}`);
      else if (r.mode === "all") conds.push(sql`${contacts.groups} @> ${tagArr}`);
      else if (r.mode === "none") conds.push(sql`not (${contacts.groups} && ${tagArr})`);
    } else if (r.field === "ds") {
      // A person's deals: ones they're the main contact on, plus ones they're linked to.
      const hasDeal = (stageFilter?: ReturnType<typeof sql>) =>
        sql`exists (select 1 from ${deals} d where (d.contact_id = ${contacts.id} or d.id in (select dc.deal_id from deal_contacts dc where dc.contact_id = ${contacts.id}))${stageFilter ? sql` and ${stageFilter}` : sql``})`;
      const inStages = r.values.length ? sql`d.stage_id in (${sql.join(r.values.map((id) => sql`${id}::uuid`), sql`, `)})` : undefined;
      if (r.mode === "notempty") conds.push(hasDeal());
      else if (r.mode === "empty") conds.push(sql`not ${hasDeal()}`);
      else if (r.mode === "include" && inStages) conds.push(hasDeal(inStages));
      else if (r.mode === "exclude" && inStages) conds.push(sql`not ${hasDeal(inStages)}`);
    } else if (r.field === "src") {
      const named = r.values.filter((v) => v !== NONE);
      const wantsNone = r.values.includes(NONE);
      const inNamed = named.length ? inArray(contacts.leadSource, named) : undefined;
      if (r.mode === "include") conds.push(or(inNamed, wantsNone ? isNull(contacts.leadSource) : undefined) ?? sql`false`);
      else {
        // Exclude: blank sources stay unless "<unspecified>" is excluded too.
        const keep = [];
        if (inNamed) keep.push(or(isNull(contacts.leadSource), sql`not ${inNamed}`));
        if (wantsNone) keep.push(sql`${contacts.leadSource} is not null`);
        conds.push(and(...keep)!);
      }
    }
  }
  const where = conds.length ? and(...conds) : undefined;
  const [rows, [{ count }]] = await Promise.all([
    db
      .select({ contact: contacts, ownerName: users.name, lastActivity, firstDeal })
      .from(contacts)
      .leftJoin(users, eq(contacts.ownerId, users.id))
      .where(where)
      .orderBy(desc(contacts.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ count: sql<number>`count(*)::int` }).from(contacts).where(where),
  ]);
  return { rows, count: count!, page, pageSize };
}

export async function search(q: string) {
  const like = `%${q}%`;
  // "403-555-1234", "(403) 555 1234" and "+14035551234" should all find the same person.
  const digits = q.replace(/\D/g, "");
  const phoneLike = digits.length >= 4 ? `%${digits}%` : null;
  const [c, d, a] = await Promise.all([
    db
      .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.email, phone: contacts.phone })
      .from(contacts)
      .where(
        or(
          ilike(contacts.firstName, like),
          ilike(contacts.lastName, like),
          ilike(contacts.email, like),
          ilike(contacts.phone, like),
          phoneLike ? ilike(contacts.phoneNormalized, phoneLike) : undefined,
          sql`(${contacts.firstName} || ' ' || ${contacts.lastName}) ilike ${like}`,
        ),
      )
      .limit(20),
    db
      .select({ id: deals.id, name: deals.name, stageLabel: stages.label })
      .from(deals)
      .innerJoin(stages, eq(deals.stageId, stages.id))
      .where(ilike(deals.name, like))
      .limit(20),
    db
      .select({
        id: activities.id,
        type: activities.type,
        subject: activities.subject,
        body: activities.body,
        direction: activities.direction,
        occurredAt: activities.occurredAt,
        participantPhone: activities.participantPhone,
        contactId: activities.contactId,
        contactFirst: contacts.firstName,
        contactLast: contacts.lastName,
        contactEmail: contacts.email,
        dealId: activities.dealId,
        dealName: deals.name,
      })
      .from(activities)
      .leftJoin(contacts, eq(activities.contactId, contacts.id))
      .leftJoin(deals, eq(activities.dealId, deals.id))
      .where(
        or(
          ilike(activities.subject, like),
          ilike(activities.body, like),
          phoneLike ? ilike(activities.participantPhone, phoneLike) : undefined,
        ),
      )
      .orderBy(desc(activities.occurredAt))
      .limit(50),
  ]);
  return { contacts: c, deals: d, activities: a };
}

/** Open tasks. With an ownerId, only that person's (each login sees its own tasks); without, the whole team's (admin "All team" view). */
export async function openTasks(ownerId?: string) {
  return db
    .select({
      task: activities,
      contactFirst: contacts.firstName,
      contactLast: contacts.lastName,
      contactEmail: contacts.email,
      dealName: deals.name,
      ownerName: users.name,
    })
    .from(activities)
    .leftJoin(contacts, eq(activities.contactId, contacts.id))
    .leftJoin(deals, eq(activities.dealId, deals.id))
    .leftJoin(users, eq(activities.ownerId, users.id))
    .where(and(eq(activities.type, "task"), isNull(activities.completedAt), ownerId ? eq(activities.ownerId, ownerId) : undefined))
    // High priority first; then most overdue (earliest due) down to no due date.
    .orderBy(sql`coalesce(${activities.priority} = 'high', false) desc`, sql`${activities.dueAt} asc nulls last`)
    .limit(200);
}

/** Dashboard numbers. Task counts are the signed-in person's own (ownerId). */
export async function dashboardStats(ownerId?: string) {
  const mine = ownerId ? sql` and owner_id = ${ownerId}` : sql``;
  const basis = sql<string | null>`sum(case when ${deals.revenueMin} is not null and ${deals.revenueMax} is not null then (${deals.revenueMin} + ${deals.revenueMax}) / 2 else coalesce(${deals.revenueMin}, ${deals.revenueMax}) end)`;
  const [byStage, byMonth, [totals], revenueByStage] = await Promise.all([
    db
      .select({ id: stages.id, label: stages.label, kind: stages.kind, hidden: stages.hidden, count: sql<number>`count(${deals.id})::int` })
      .from(stages)
      .leftJoin(deals, eq(deals.stageId, stages.id))
      .groupBy(stages.id)
      .orderBy(asc(stages.position)),
    db
      .select({
        month: sql<string>`to_char(date_trunc('month', ${deals.createdAt}), 'YYYY-MM')`,
        count: sql<number>`count(*)::int`,
      })
      .from(deals)
      .where(sql`${deals.createdAt} > now() - interval '12 months'`)
      .groupBy(sql`1`)
      .orderBy(sql`1`),
    db
      .select({
        contacts: sql<number>`(select count(*)::int from ${contacts})`,
        deals: sql<number>`(select count(*)::int from ${deals})`,
        openTasks: sql<number>`(select count(*)::int from ${activities} where type = 'task' and completed_at is null${mine})`,
        overdueTasks: sql<number>`(select count(*)::int from ${activities} where type = 'task' and completed_at is null and due_at < now()${mine})`,
      })
      .from(sql`(select 1) as x`),
    db
      .select({
        label: stages.label,
        deals: sql<number>`count(${deals.id}) filter (where ${deals.revenueMin} is not null or ${deals.revenueMax} is not null)::int`,
        revenue: basis,
      })
      .from(stages)
      .innerJoin(deals, eq(deals.stageId, stages.id))
      .groupBy(stages.id)
      .orderBy(asc(stages.position)),
  ]);
  return { byStage, byMonth, totals, revenueByStage };
}

/** Contacts by id, in the order given (for showing a template's saved recipients). */
export async function getContactsByIds(ids: string[]) {
  if (!ids.length) return [];
  const rows = await db
    .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.email, phone: contacts.phone })
    .from(contacts)
    .where(inArray(contacts.id, ids));
  const byId = new Map(rows.map((r) => [r.id, { ...r, name: fullName(r) }]));
  return ids.map((id) => byId.get(id)).filter((r) => !!r);
}

export async function listTemplates(kind: "email" | "sms") {
  return db
    .select()
    .from(schema.templates)
    .where(eq(schema.templates.kind, kind))
    .orderBy(asc(schema.templates.name));
}

/** Closed (won-stage) Buyers and Sellers deals since the growth goal started, split into the four closed categories. */
export async function growthGoalStats(since: string) {
  const rows = await db
    .select({ pipeline: stages.pipeline, label: stages.label, count: sql<number>`count(*)::int` })
    .from(deals)
    .innerJoin(stages, eq(deals.stageId, stages.id))
    .where(and(eq(stages.kind, "won"), sql`${deals.stageEnteredAt} >= ${since}`))
    .groupBy(stages.id);
  const byCategory = Object.fromEntries(CLOSED_CATEGORIES.map((c) => [c.key, 0])) as Record<ClosedCategoryKey, number>;
  for (const r of rows) {
    const c = closedCategory(r.pipeline, r.label);
    if (c) byCategory[c.key] += r.count;
  }
  const inbound = byCategory.buyerRes + byCategory.buyerCom;
  const outbound = byCategory.sellerRes + byCategory.sellerCom;
  return { byCategory, inbound, outbound, total: inbound + outbound };
}

/** Emails set to go out later (or that failed) on a contact or a deal, soonest first. */
export async function scheduledEmailsFor(where: { contactId?: string; dealId?: string }) {
  const se = schema.scheduledEmails;
  const rows = await db
    .select({ id: se.id, sendAt: se.sendAt, subject: se.subject, toList: se.toList, status: se.status, error: se.error })
    .from(se)
    .where(
      and(
        inArray(se.status, ["scheduled", "sending", "failed"]),
        where.dealId ? eq(se.dealId, where.dealId) : eq(se.contactId, where.contactId ?? "00000000-0000-0000-0000-000000000000"),
      ),
    )
    .orderBy(asc(se.sendAt));
  return rows.map((r) => ({ ...r, sendAt: r.sendAt.toISOString() }));
}

import { and, arrayContains, asc, desc, eq, gte, ilike, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { linkActivitiesByPhone } from "@/lib/contact-links";
import { APP_TIME_ZONE, fullName } from "@/lib/format";
import { normalizePhone } from "@/lib/phone";
import { setTaskDone } from "@/lib/task-repeat";
import { addWelcomeTaskIfWon } from "@/lib/won-task";

/**
 * What an AI assistant can do in the CRM over MCP (see app/api/mcp). Every call runs as the team member
 * who approved the connection, and anything it creates is owned by them. Nothing here sends emails or
 * texts or deletes records: those stay in the CRM itself.
 */

const { contacts, deals, stages, activities, users } = schema;

type User = typeof users.$inferSelect;
export type ToolContext = { user: User; origin: string; appName: string };

type Tool<S extends z.ZodObject> = {
  name: string;
  title: string;
  description: string;
  input: S;
  readOnly?: boolean;
  run: (args: z.infer<S>, ctx: ToolContext) => Promise<unknown>;
};

const tool = <S extends z.ZodObject>(t: Tool<S>) => t as unknown as Tool<z.ZodObject>;

// ---------- helpers ----------

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** Accepts "contact:<uuid>", "deal:<uuid>", a CRM link or a bare id. */
const idOf = (raw: string | null | undefined) => (raw ? (raw.match(UUID)?.[0]?.toLowerCase() ?? null) : null);
const kindOf = (raw: string) => (/deal/i.test(raw) ? "deal" : /task|activit/i.test(raw) ? "task" : /contact/i.test(raw) ? "contact" : null);

const clean = (s: string | null | undefined) => {
  const t = s?.trim();
  return t ? t : null;
};

/** Offset of the CRM's time zone (brand.config.ts) at a moment, like "-07:00". */
function zoneOffset(at: Date) {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: APP_TIME_ZONE, timeZoneName: "longOffset" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  const m = part?.match(/GMT([+-]\d{2}):?(\d{2})?/);
  return m ? `${m[1]}:${m[2] ?? "00"}` : "+00:00";
}

/** "2026-12-03" (9 AM local), "2026-12-03T14:00" (local) or a full ISO time. */
function parseWhen(raw: string | null | undefined): Date | null {
  const s = clean(raw);
  if (!s) return null;
  let iso = s;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) iso = `${s}T09:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(iso)) iso = `${iso}${zoneOffset(new Date(`${iso}Z`))}`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error(`Couldn't read the date "${s}". Use YYYY-MM-DD or an ISO date-time.`);
  return d;
}

const local = (d: Date | null | undefined) =>
  d ? new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, dateStyle: "medium", timeStyle: "short" }).format(d) : null;

const money = (v: string | null) => (v === null ? null : Number(v));

async function resolveStage(raw: string) {
  const all = await db.select().from(stages).orderBy(asc(stages.position));
  const id = idOf(raw);
  const want = raw.trim().toLowerCase();
  const hit =
    (id && all.find((s) => s.id === id)) ||
    all.find((s) => s.label.toLowerCase() === want) ||
    all.find((s) => s.label.toLowerCase().includes(want));
  if (!hit) throw new Error(`No stage called "${raw}". Stages: ${all.map((s) => s.label).join(", ")}`);
  return hit;
}

async function resolveUser(email: string | null | undefined, fallback: User) {
  if (!clean(email)) return fallback;
  const u = await db.query.users.findFirst({ where: sql`lower(${users.email}) = ${email!.trim().toLowerCase()}` });
  if (!u) throw new Error(`${email} isn't on the CRM team`);
  return u;
}

async function mustContact(raw: string | null | undefined) {
  const id = idOf(raw);
  if (!id) return null;
  const [c] = await db.select({ id: contacts.id }).from(contacts).where(eq(contacts.id, id));
  if (!c) throw new Error(`Contact ${raw} not found`);
  return c.id;
}

async function mustDeal(raw: string | null | undefined) {
  const id = idOf(raw);
  if (!id) return null;
  const [d] = await db.select({ id: deals.id, contactId: deals.contactId }).from(deals).where(eq(deals.id, id));
  if (!d) throw new Error(`Deal ${raw} not found`);
  return d;
}

const contactUrl = (o: string, id: string) => `${o}/contacts/${id}`;
const dealUrl = (o: string, id: string) => `${o}/deals/${id}`;

function contactSummary(c: typeof contacts.$inferSelect, origin: string) {
  return {
    id: `contact:${c.id}`,
    name: fullName(c),
    email: c.email,
    phone: c.phone,
    address: c.address,
    city: c.city,
    lead_status: c.leadStatus,
    lead_source: c.leadSource,
    groups: c.groups,
    created: local(c.createdAt),
    url: contactUrl(origin, c.id),
  };
}

function activityLine(a: typeof activities.$inferSelect, owner: string | null) {
  const when = a.type === "task" ? (a.completedAt ? `done ${local(a.completedAt)}` : a.dueAt ? `due ${local(a.dueAt)}` : "no due date") : local(a.occurredAt);
  const text = [a.subject, a.body].filter(Boolean).join(": ").replace(/\s+/g, " ").slice(0, 600);
  return `- [${a.type}${a.direction ? ` ${a.direction}` : ""}] ${when}${owner ? ` (${owner})` : ""} ${text}${a.type === "task" ? ` [task:${a.id}]` : ""}`;
}

// ---------- fields shared by create/update ----------

const contactFields = {
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  address: z.string().optional().describe("Street address"),
  city: z.string().optional(),
  lead_status: z.string().optional(),
  lead_source: z.string().optional().describe("How they found us, e.g. Website, Referral, Phone call"),
  message: z.string().optional().describe("Their inquiry or a short note about what they want"),
  groups: z.array(z.string()).optional().describe("Group slugs (see list_contact_groups or the Groups filter). Replaces the current list."),
};

function contactValues(a: Partial<Record<keyof typeof contactFields, unknown>>) {
  const v: Partial<typeof contacts.$inferInsert> = {};
  const set = <K extends keyof typeof contacts.$inferInsert>(k: K, val: unknown) => {
    if (val !== undefined) v[k] = (typeof val === "string" ? clean(val) : val) as never;
  };
  set("firstName", a.first_name);
  set("lastName", a.last_name);
  set("email", typeof a.email === "string" ? a.email.trim().toLowerCase() : undefined);
  set("phone", a.phone);
  set("address", a.address);
  set("city", a.city);
  set("leadStatus", a.lead_status);
  set("leadSource", a.lead_source);
  set("message", a.message);
  if (Array.isArray(a.groups)) v.groups = (a.groups as string[]).map((g) => g.trim().toLowerCase().replace(/\s+/g, "-")).filter(Boolean);
  if (a.phone !== undefined) v.phoneNormalized = normalizePhone(v.phone ?? null);
  return v;
}

const dealFields = {
  contact_id: z.string().optional().describe("The client's contact id"),
  stage: z.string().optional().describe("Stage name (see pipeline_summary) or id"),
  revenue_min: z.number().optional().describe("Projected yearly revenue, low end (CAD)"),
  revenue_max: z.number().optional().describe("Projected yearly revenue, high end (CAD)"),
  address: z.string().optional(),
  property_type: z.enum(["sfh", "duplex", "condo", "townhome", "acreage", "basement_suite"]).optional(),
  bedrooms: z.number().int().min(1).max(10).optional(),
  bathrooms: z.number().int().min(1).max(10).optional(),
  furnishing: z.enum(["furnished", "unfurnished", "partly"]).optional(),
  guest_count: z.number().int().min(1).max(16).optional().describe("Guests the home sleeps; 16 means 16+"),
  deal_type: z.enum(["inbound", "outbound"]).optional(),
  close_date: z.string().optional().describe("YYYY-MM-DD"),
  next_step: z.string().optional(),
  description: z.string().optional(),
  owner_email: z.string().optional().describe("Team member who owns it (default: you)"),
};

async function dealValues(a: Partial<Record<keyof typeof dealFields, unknown>>, ctx: ToolContext) {
  const v: Partial<typeof deals.$inferInsert> = {};
  if (a.contact_id !== undefined) v.contactId = await mustContact(a.contact_id as string);
  if (a.revenue_min !== undefined) v.revenueMin = String(a.revenue_min);
  if (a.revenue_max !== undefined) v.revenueMax = String(a.revenue_max);
  if (v.revenueMin && v.revenueMax && Number(v.revenueMin) > Number(v.revenueMax)) [v.revenueMin, v.revenueMax] = [v.revenueMax, v.revenueMin];
  if (a.address !== undefined) v.address = clean(a.address as string);
  if (a.property_type !== undefined) v.propertyType = a.property_type as never;
  if (a.bedrooms !== undefined) v.bedrooms = a.bedrooms as number;
  if (a.bathrooms !== undefined) v.bathrooms = a.bathrooms as number;
  if (a.furnishing !== undefined) v.furnishing = a.furnishing as never;
  if (a.guest_count !== undefined) v.guestCount = a.guest_count as number;
  if (a.deal_type !== undefined) v.dealType = a.deal_type as never;
  if (a.close_date !== undefined) v.closeDate = parseWhen(a.close_date as string);
  if (a.next_step !== undefined) v.nextStep = clean(a.next_step as string);
  if (a.description !== undefined) v.description = clean(a.description as string);
  if (a.owner_email !== undefined) v.ownerId = (await resolveUser(a.owner_email as string, ctx.user)).id;
  return v;
}

/** Same as dragging a deal to a stage on the board: stage history, and the welcome task when it's won. */
async function moveToStage(dealId: string, stageId: string, userId: string) {
  await db.transaction(async (tx) => {
    const [deal] = await tx.select().from(deals).where(eq(deals.id, dealId));
    if (!deal || deal.stageId === stageId) return;
    const now = new Date();
    await tx.update(schema.stageHistory).set({ exitedAt: now }).where(and(eq(schema.stageHistory.dealId, dealId), isNull(schema.stageHistory.exitedAt)));
    await tx.insert(schema.stageHistory).values({ dealId, stageId, enteredAt: now });
    await tx.update(deals).set({ stageId, stageEnteredAt: now, updatedAt: now }).where(eq(deals.id, dealId));
    await addWelcomeTaskIfWon(tx, deal, stageId, userId);
  });
}

// ---------- tools ----------

export const TOOLS = [
  tool({
    name: "search",
    title: "Search the CRM",
    description:
      "Find contacts and deals by name, email, phone number, address or city. Returns ids to pass to fetch (for full details and history) or to the update tools.",
    readOnly: true,
    input: z.object({ query: z.string().min(1).describe("Name, email, phone, address, city or deal name") }),
    async run({ query }, { origin }) {
      const like = `%${query.trim()}%`;
      const digits = query.replace(/\D/g, "");
      const phoneLike = digits.length >= 4 ? `%${digits}%` : null;
      const [cs, ds] = await Promise.all([
        db
          .select()
          .from(contacts)
          .where(
            or(
              ilike(contacts.firstName, like),
              ilike(contacts.lastName, like),
              ilike(contacts.email, like),
              ilike(contacts.phone, like),
              ilike(contacts.address, like),
              ilike(contacts.city, like),
              phoneLike ? ilike(contacts.phoneNormalized, phoneLike) : undefined,
              sql`(coalesce(${contacts.firstName}, '') || ' ' || coalesce(${contacts.lastName}, '')) ilike ${like}`,
            ),
          )
          .orderBy(desc(contacts.updatedAt))
          .limit(20),
        db
          .select({ id: deals.id, name: deals.name, address: deals.address, stage: stages.label })
          .from(deals)
          .innerJoin(stages, eq(deals.stageId, stages.id))
          .leftJoin(contacts, eq(deals.contactId, contacts.id))
          .where(
            or(
              ilike(deals.name, like),
              ilike(deals.address, like),
              ilike(contacts.email, like),
              sql`(coalesce(${contacts.firstName}, '') || ' ' || coalesce(${contacts.lastName}, '')) ilike ${like}`,
            ),
          )
          .orderBy(desc(deals.updatedAt))
          .limit(20),
      ]);
      return {
        results: [
          ...cs.map((c) => ({
            id: `contact:${c.id}`,
            title: `${fullName(c)} (contact)`,
            text: [c.email, c.phone, c.address, c.city, c.leadStatus].filter(Boolean).join(" · "),
            url: contactUrl(origin, c.id),
          })),
          ...ds.map((d) => ({
            id: `deal:${d.id}`,
            title: `${d.name} (deal, ${d.stage})`,
            text: [d.address].filter(Boolean).join(" · "),
            url: dealUrl(origin, d.id),
          })),
        ],
      };
    },
  }),

  tool({
    name: "fetch",
    title: "Open a contact or deal",
    description: "Full details of a contact or deal by id (from search): fields, deals, open tasks and the latest notes, calls, emails, texts and meetings.",
    readOnly: true,
    input: z.object({ id: z.string().describe('An id from search, like "contact:…" or "deal:…"') }),
    async run({ id: raw }, { origin }) {
      const id = idOf(raw);
      if (!id) throw new Error("That isn't a CRM id");
      let kind = kindOf(raw);
      if (!kind) {
        const [isDeal] = await db.select({ id: deals.id }).from(deals).where(eq(deals.id, id));
        kind = isDeal ? "deal" : "contact";
      }
      const timeline = async (where: ReturnType<typeof or>) =>
        db
          .select({ a: activities, owner: users.name })
          .from(activities)
          .leftJoin(users, eq(activities.ownerId, users.id))
          .where(where)
          .orderBy(desc(activities.occurredAt))
          .limit(40);

      if (kind === "deal") {
        const [row] = await db
          .select({ deal: deals, stage: stages.label, contact: contacts, owner: users.name })
          .from(deals)
          .innerJoin(stages, eq(deals.stageId, stages.id))
          .leftJoin(contacts, eq(deals.contactId, contacts.id))
          .leftJoin(users, eq(deals.ownerId, users.id))
          .where(eq(deals.id, id));
        if (!row) throw new Error("Deal not found");
        const d = row.deal;
        const items = await timeline(or(eq(activities.dealId, id), d.contactId ? eq(activities.contactId, d.contactId) : undefined));
        const meta = {
          stage: row.stage,
          owner: row.owner,
          contact: row.contact ? { id: `contact:${row.contact.id}`, name: fullName(row.contact), email: row.contact.email, phone: row.contact.phone } : null,
          revenue_min: money(d.revenueMin),
          revenue_max: money(d.revenueMax),
          address: d.address,
          property_type: d.propertyType,
          bedrooms: d.bedrooms,
          bathrooms: d.bathrooms,
          furnishing: d.furnishing,
          guest_count: d.guestCount,
          deal_type: d.dealType,
          close_date: local(d.closeDate),
          next_step: d.nextStep,
          description: d.description,
          in_stage_since: local(d.stageEnteredAt),
          created: local(d.createdAt),
        };
        return {
          id: `deal:${d.id}`,
          title: d.name,
          url: dealUrl(origin, d.id),
          metadata: meta,
          text: [`Deal: ${d.name}`, JSON.stringify(meta, null, 1), "", "Timeline (newest first):", ...items.map((i) => activityLine(i.a, i.owner))].join("\n"),
        };
      }

      if (kind === "task") {
        const [t] = await db.select().from(activities).where(eq(activities.id, id));
        if (!t) throw new Error("Not found");
        return { id: `task:${t.id}`, title: t.subject ?? "Task", text: activityLine(t, null), metadata: { contact_id: t.contactId, deal_id: t.dealId } };
      }

      const [c] = await db.select().from(contacts).where(eq(contacts.id, id));
      if (!c) throw new Error("Contact not found");
      const [cDeals, items] = await Promise.all([
        db
          .select({ id: deals.id, name: deals.name, stage: stages.label })
          .from(deals)
          .innerJoin(stages, eq(deals.stageId, stages.id))
          .where(eq(deals.contactId, id))
          .orderBy(desc(deals.createdAt)),
        timeline(or(eq(activities.contactId, id))),
      ]);
      const meta = {
        ...contactSummary(c, origin),
        lifecycle_stage: c.lifecycleStage,
        message: c.message,
        property_type: c.propertyType,
        bedrooms: c.bedrooms,
        deals: cDeals.map((d) => ({ id: `deal:${d.id}`, name: d.name, stage: d.stage })),
      };
      return {
        id: `contact:${c.id}`,
        title: fullName(c),
        url: contactUrl(origin, c.id),
        metadata: meta,
        text: [`Contact: ${fullName(c)}`, JSON.stringify(meta, null, 1), "", "Timeline (newest first):", ...items.map((i) => activityLine(i.a, i.owner))].join("\n"),
      };
    },
  }),

  tool({
    name: "pipeline_summary",
    title: "Pipeline summary",
    description: "The deal stages in board order with how many deals and how much projected revenue sit in each, plus the contact total and your own open/overdue task counts.",
    readOnly: true,
    input: z.object({}),
    async run(_args, ctx) {
      const mid = sql<string | null>`sum(case when ${deals.revenueMin} is not null and ${deals.revenueMax} is not null then (${deals.revenueMin} + ${deals.revenueMax}) / 2 else coalesce(${deals.revenueMin}, ${deals.revenueMax}) end)`;
      const [byStage, [totals]] = await Promise.all([
        db
          .select({ stage: stages.label, kind: stages.kind, deals: sql<number>`count(${deals.id})::int`, projected_revenue: mid })
          .from(stages)
          .leftJoin(deals, eq(deals.stageId, stages.id))
          .groupBy(stages.id)
          .orderBy(asc(stages.position)),
        db
          .select({
            contacts: sql<number>`(select count(*)::int from ${contacts})`,
            open_tasks: sql<number>`(select count(*)::int from ${activities} where type = 'task' and completed_at is null and owner_id = ${ctx.user.id})`,
            overdue_tasks: sql<number>`(select count(*)::int from ${activities} where type = 'task' and completed_at is null and due_at < now() and owner_id = ${ctx.user.id})`,
          })
          .from(sql`(select 1) as x`),
      ]);
      return { stages: byStage.map((s) => ({ ...s, projected_revenue: s.projected_revenue ? Math.round(Number(s.projected_revenue)) : 0 })), ...totals };
    },
  }),

  tool({
    name: "list_deals",
    title: "List deals",
    description: "Deals, newest first, optionally only in one stage, owned by one person, or matching some text.",
    readOnly: true,
    input: z.object({
      stage: z.string().optional().describe("Stage name"),
      query: z.string().optional().describe("Text in the deal name, address or client name"),
      owner_email: z.string().optional(),
      limit: z.number().int().min(1).max(100).optional(),
    }),
    async run({ stage, query, owner_email, limit }, ctx) {
      const conds = [];
      if (stage) conds.push(eq(deals.stageId, (await resolveStage(stage)).id));
      if (owner_email) conds.push(eq(deals.ownerId, (await resolveUser(owner_email, ctx.user)).id));
      if (query) {
        const like = `%${query.trim()}%`;
        conds.push(or(ilike(deals.name, like), ilike(deals.address, like), sql`(coalesce(${contacts.firstName}, '') || ' ' || coalesce(${contacts.lastName}, '')) ilike ${like}`));
      }
      const rows = await db
        .select({ deal: deals, stage: stages.label, contact: contacts, owner: users.name })
        .from(deals)
        .innerJoin(stages, eq(deals.stageId, stages.id))
        .leftJoin(contacts, eq(deals.contactId, contacts.id))
        .leftJoin(users, eq(deals.ownerId, users.id))
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(desc(deals.createdAt))
        .limit(limit ?? 25);
      return {
        deals: rows.map((r) => ({
          id: `deal:${r.deal.id}`,
          name: r.deal.name,
          stage: r.stage,
          contact: r.contact ? fullName(r.contact) : null,
          owner: r.owner,
          revenue_min: money(r.deal.revenueMin),
          revenue_max: money(r.deal.revenueMax),
          address: r.deal.address,
          next_step: r.deal.nextStep,
          created: local(r.deal.createdAt),
          url: dealUrl(ctx.origin, r.deal.id),
        })),
      };
    },
  }),

  tool({
    name: "list_tasks",
    title: "List tasks",
    description: "Tasks, high priority and soonest due first. Defaults to your own open tasks.",
    readOnly: true,
    input: z.object({
      who: z.enum(["me", "everyone"]).optional().describe("Default: me"),
      status: z.enum(["open", "overdue", "due_today", "completed"]).optional().describe("Default: open"),
      contact_id: z.string().optional(),
      deal_id: z.string().optional(),
      limit: z.number().int().min(1).max(100).optional(),
    }),
    async run({ who, status, contact_id, deal_id, limit }, ctx) {
      const conds = [eq(activities.type, "task")];
      if ((who ?? "me") === "me") conds.push(eq(activities.ownerId, ctx.user.id));
      const st = status ?? "open";
      if (st === "completed") conds.push(isNotNull(activities.completedAt));
      else conds.push(isNull(activities.completedAt));
      if (st === "overdue") conds.push(lt(activities.dueAt, new Date()));
      if (st === "due_today") {
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(new Date());
        const end = parseWhen(`${today}T23:59:59`)!;
        conds.push(lt(activities.dueAt, end));
      }
      const cid = idOf(contact_id);
      const did = idOf(deal_id);
      if (cid) conds.push(eq(activities.contactId, cid));
      if (did) conds.push(eq(activities.dealId, did));
      const rows = await db
        .select({ t: activities, owner: users.name, contact: contacts, deal: deals.name })
        .from(activities)
        .leftJoin(users, eq(activities.ownerId, users.id))
        .leftJoin(contacts, eq(activities.contactId, contacts.id))
        .leftJoin(deals, eq(activities.dealId, deals.id))
        .where(and(...conds))
        .orderBy(
          ...(st === "completed"
            ? [desc(activities.completedAt)]
            : [sql`coalesce(${activities.priority} = 'high', false) desc`, sql`${activities.dueAt} asc nulls last`]),
        )
        .limit(limit ?? 50);
      return {
        tasks: rows.map((r) => ({
          id: `task:${r.t.id}`,
          title: r.t.subject,
          notes: r.t.body,
          due: local(r.t.dueAt),
          overdue: !r.t.completedAt && !!r.t.dueAt && r.t.dueAt < new Date(),
          priority: r.t.priority,
          type: r.t.taskType,
          owner: r.owner,
          contact: r.contact ? { id: `contact:${r.contact.id}`, name: fullName(r.contact) } : null,
          deal: r.t.dealId ? { id: `deal:${r.t.dealId}`, name: r.deal } : null,
          completed: local(r.t.completedAt),
        })),
      };
    },
  }),

  tool({
    name: "list_contacts",
    title: "List contacts",
    description: "Contacts, newest first, optionally filtered by group, lead status, lead source, or added in the last N days.",
    readOnly: true,
    input: z.object({
      group: z.string().optional(),
      lead_status: z.string().optional(),
      lead_source: z.string().optional(),
      added_in_last_days: z.number().int().min(1).max(3650).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    }),
    async run({ group, lead_status, lead_source, added_in_last_days, limit }, { origin }) {
      const conds = [];
      if (group) conds.push(arrayContains(contacts.groups, [group.trim().toLowerCase()]));
      if (lead_status) conds.push(ilike(contacts.leadStatus, lead_status.trim()));
      if (lead_source) conds.push(ilike(contacts.leadSource, lead_source.trim()));
      if (added_in_last_days) conds.push(gte(contacts.createdAt, new Date(Date.now() - added_in_last_days * 86_400_000)));
      const rows = await db
        .select()
        .from(contacts)
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(desc(contacts.createdAt))
        .limit(limit ?? 25);
      return { contacts: rows.map((c) => contactSummary(c, origin)) };
    },
  }),

  tool({
    name: "create_contact",
    title: "Add a contact",
    description: "Add a new contact (owned by you). Search first so you don't make a duplicate. Needs at least a name, email or phone.",
    input: z.object(contactFields),
    async run(args, ctx) {
      const v = contactValues(args);
      if (!v.firstName && !v.lastName && !v.email && !v.phone) throw new Error("Give at least a name, email or phone");
      const [c] = await db
        .insert(contacts)
        .values({ ...v, ownerId: ctx.user.id, source: `${ctx.appName} (AI assistant)` })
        .returning();
      await linkActivitiesByPhone(db, c!.id, c!.phoneNormalized);
      return { created: contactSummary(c!, ctx.origin) };
    },
  }),

  tool({
    name: "update_contact",
    title: "Update a contact",
    description: "Change a contact's details. Only the fields you pass are changed.",
    input: z.object({ id: z.string().describe("Contact id"), ...contactFields }),
    async run({ id: raw, ...args }, ctx) {
      const id = await mustContact(raw);
      if (!id) throw new Error("That isn't a contact id");
      const v = contactValues(args);
      if (!Object.keys(v).length) throw new Error("Nothing to change");
      const [c] = await db.update(contacts).set({ ...v, updatedAt: new Date() }).where(eq(contacts.id, id)).returning();
      if (v.phoneNormalized) await linkActivitiesByPhone(db, id, v.phoneNormalized);
      return { updated: contactSummary(c!, ctx.origin) };
    },
  }),

  tool({
    name: "create_deal",
    title: "Create a deal",
    description: "Create a deal on the board (owned by you unless owner_email is given). Default stage is the first one.",
    input: z.object({ name: z.string().min(1), ...dealFields }),
    async run({ name, stage, ...args }, ctx) {
      const st = stage ? await resolveStage(stage) : (await db.select().from(stages).orderBy(asc(stages.position)).limit(1))[0];
      if (!st) throw new Error("The pipeline has no stages yet");
      const v = await dealValues(args, ctx);
      const now = new Date();
      const [d] = await db
        .insert(deals)
        .values({ ...v, name: name.trim(), stageId: st.id, ownerId: v.ownerId ?? ctx.user.id, stageEnteredAt: now, sortOrder: -now.getTime() / 1000 })
        .returning();
      await db.insert(schema.stageHistory).values({ dealId: d!.id, stageId: st.id, enteredAt: now });
      await addWelcomeTaskIfWon(db, d!, st.id, ctx.user.id);
      return { created: { id: `deal:${d!.id}`, name: d!.name, stage: st.label, url: dealUrl(ctx.origin, d!.id) } };
    },
  }),

  tool({
    name: "update_deal",
    title: "Update a deal",
    description: "Change a deal's details or move it to another stage (same as dragging it on the board). Only the fields you pass are changed.",
    input: z.object({ id: z.string().describe("Deal id"), name: z.string().optional(), ...dealFields }),
    async run({ id: raw, name, stage, ...args }, ctx) {
      const d = await mustDeal(raw);
      if (!d) throw new Error("That isn't a deal id");
      const v = await dealValues(args, ctx);
      if (name !== undefined && clean(name)) v.name = name.trim();
      if (Object.keys(v).length) await db.update(deals).set({ ...v, updatedAt: new Date() }).where(eq(deals.id, d.id));
      let stageLabel: string | undefined;
      if (stage) {
        const st = await resolveStage(stage);
        await moveToStage(d.id, st.id, ctx.user.id);
        stageLabel = st.label;
      }
      if (!Object.keys(v).length && !stage) throw new Error("Nothing to change");
      return { updated: { id: `deal:${d.id}`, ...(stageLabel ? { stage: stageLabel } : {}), url: dealUrl(ctx.origin, d.id) } };
    },
  }),

  tool({
    name: "log_activity",
    title: "Add a note or log a call or meeting",
    description: "Add a note to a contact and/or deal, or log a call, meeting or email that happened outside the CRM. It appears on the record's timeline under your name.",
    input: z.object({
      type: z.enum(["note", "call", "meeting", "email"]).optional().describe("Default: note"),
      body: z.string().min(1).describe("What to record"),
      subject: z.string().optional(),
      contact_id: z.string().optional(),
      deal_id: z.string().optional(),
      direction: z.enum(["inbound", "outbound"]).optional().describe("For calls and emails"),
      occurred_at: z.string().optional().describe("When it happened (default: now). YYYY-MM-DD or ISO date-time"),
    }),
    async run({ type, body, subject, contact_id, deal_id, direction, occurred_at }, ctx) {
      const deal = await mustDeal(deal_id);
      const contactId = (await mustContact(contact_id)) ?? deal?.contactId ?? null;
      if (!contactId && !deal) throw new Error("Say which contact or deal this is for");
      const [a] = await db
        .insert(activities)
        .values({
          type: type ?? "note",
          subject: clean(subject),
          body: body.trim(),
          direction: direction ?? null,
          contactId,
          dealId: deal?.id ?? null,
          ownerId: ctx.user.id,
          occurredAt: parseWhen(occurred_at) ?? new Date(),
          metadata: { source: "ai", app: ctx.appName },
        })
        .returning({ id: activities.id });
      return { logged: { id: a!.id, type: type ?? "note", url: deal ? dealUrl(ctx.origin, deal.id) : contactUrl(ctx.origin, contactId!) } };
    },
  }),

  tool({
    name: "create_task",
    title: "Create a task",
    description: "Create a to-do, call or email task, optionally on a contact or deal, due at a time. Assigned to you unless assignee_email is given. The CRM emails the owner when it's due.",
    input: z.object({
      title: z.string().min(1),
      notes: z.string().optional(),
      due: z.string().optional().describe("YYYY-MM-DD (9 AM local time) or ISO date-time"),
      priority: z.enum(["low", "medium", "high"]).optional(),
      task_type: z.enum(["todo", "call", "email"]).optional(),
      contact_id: z.string().optional(),
      deal_id: z.string().optional(),
      assignee_email: z.string().optional(),
    }),
    async run({ title, notes, due, priority, task_type, contact_id, deal_id, assignee_email }, ctx) {
      const deal = await mustDeal(deal_id);
      const contactId = (await mustContact(contact_id)) ?? deal?.contactId ?? null;
      const owner = await resolveUser(assignee_email, ctx.user);
      const dueAt = parseWhen(due);
      const [t] = await db
        .insert(activities)
        .values({
          type: "task",
          subject: title.trim(),
          body: clean(notes),
          dueAt,
          priority: priority ?? null,
          taskType: task_type ?? "todo",
          contactId,
          dealId: deal?.id ?? null,
          ownerId: owner.id,
          occurredAt: new Date(),
          metadata: { source: "ai", app: ctx.appName },
        })
        .returning({ id: activities.id });
      return { created: { id: `task:${t!.id}`, title, due: local(dueAt), owner: owner.name } };
    },
  }),

  tool({
    name: "complete_task",
    title: "Complete a task",
    description: "Mark a task done (id from list_tasks). Repeating tasks get their next one created, like ticking it off in the CRM.",
    input: z.object({ id: z.string() }),
    async run({ id: raw }) {
      const id = idOf(raw);
      if (!id) throw new Error("That isn't a task id");
      const [t] = await db.select().from(activities).where(and(eq(activities.id, id), eq(activities.type, "task")));
      if (!t) throw new Error("Task not found");
      if (t.completedAt) return { already_done: true };
      await setTaskDone(t, true);
      return { completed: { id: `task:${id}`, title: t.subject } };
    },
  }),
];

export function toolList() {
  return TOOLS.map((t) => {
    const { $schema: _s, ...inputSchema } = z.toJSONSchema(t.input, { io: "input" }) as Record<string, unknown>;
    return {
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema,
      annotations: { title: t.title, readOnlyHint: !!t.readOnly, destructiveHint: false, openWorldHint: false },
    };
  });
}

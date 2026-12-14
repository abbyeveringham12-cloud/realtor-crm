"use server";

/**
 * One-time import from Follow Up Boss, run from Admin > Import. Uses the FUB_API_KEY environment variable
 * (Netlify: Project configuration > Environment variables). Each call does one small batch so it fits in a
 * serverless request; the Import page keeps calling until a step reports done. Safe to re-run: people,
 * deals and history are matched by their Follow Up Boss id and never duplicated.
 */

import { and, asc, eq, inArray, like, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { normalizePhone } from "@/lib/phone";
import { currentUser, isAdmin } from "@/lib/session";
import { dealTypeForPipeline, type PipelineKey } from "@/lib/pipelines";

const { contacts, deals, stages, activities, users, contactOptions, dealContacts, stageHistory } = schema;
const API = "https://api.followupboss.com/v1";

export type StepResult = { ok: true; done: boolean; cursor: string; count: number; total: number | null; imported: number } | { ok: false; error: string };

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[$,\s]/g, "")) : NaN;
  return Number.isFinite(n) && n !== 0 ? String(n) : null;
};
const date = (v: unknown) => {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s.length === 10 ? `${s}T12:00:00Z` : s);
  return Number.isNaN(d.getTime()) ? null : d;
};
const slug = (v: string) => v.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "tag";

async function guard(): Promise<string | null> {
  const me = await currentUser();
  if (!me || !isAdmin(me)) return "Only an admin can run the import.";
  if (!process.env.FUB_API_KEY) return "FUB_API_KEY isn't set in Netlify's environment variables yet (then redeploy).";
  return null;
}

async function fub(path: string): Promise<Json> {
  const auth = Buffer.from(`${process.env.FUB_API_KEY}:`).toString("base64");
  for (let attempt = 0; attempt < 4; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        headers: { Authorization: `Basic ${auth}`, Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      // Network blip or a slow answer ("fetch failed"): try again rather than stopping the import.
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      continue;
    }
    if (res.status === 401) throw new Error("Follow Up Boss rejected the API key. Check FUB_API_KEY in Netlify.");
    if (!res.ok) throw new Error(`Follow Up Boss said ${res.status} for ${path.split("?")[0]}.`);
    return (await res.json()) as Json;
  }
  throw new Error("Couldn't reach Follow Up Boss. Wait a minute and press Resume.");
}

const list = (body: Json, ...keys: string[]) => {
  for (const k of keys) if (Array.isArray(body[k])) return body[k] as Json[];
  return [];
};
const total = (body: Json) => {
  const m = body._metadata as Json | undefined;
  return typeof m?.total === "number" ? m.total : null;
};

/** FUB's cursor for the next page (offset paging stops at 2,000 records). */
const nextCursor = (body: Json) => {
  const m = body._metadata as Json | undefined;
  return typeof m?.next === "string" && m.next ? m.next : null;
};

async function wrap(fn: () => Promise<StepResult>): Promise<StepResult> {
  const err = await guard();
  if (err) return { ok: false, error: err };
  try {
    return await fn();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

/** Team members by lower-case name, for "Assigned to" and deal agents. */
async function userMap() {
  const rows = await db.select({ id: users.id, name: users.name }).from(users);
  return new Map(rows.map((u) => [u.name.trim().toLowerCase(), u.id]));
}

/** Custom field value by a loose name match (FUB names them customBirthday, customKidsNames, …). */
function custom(p: Json, ...needles: string[]) {
  for (const [k, v] of Object.entries(p)) {
    if (!k.startsWith("custom")) continue;
    const key = k.slice(6).toLowerCase().replace(/[^a-z]/g, "");
    if (needles.some((n) => key.includes(n))) {
      const s = Array.isArray(v) ? v.join(", ") : v == null ? null : String(v).trim();
      if (s) return s;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------
// Step 1: people

export async function importFubPeople(cursor: string): Promise<StepResult> {
  return wrap(async () => {
    const body = await fub(`/people?limit=25&fields=allFields${cursor ? `&next=${encodeURIComponent(cursor)}` : ""}`);
    const people = list(body, "people");
    const owners = await userMap();

    // Groups and lead sources for the whole page in one insert (was one query per tag per person).
    const tagsOf = (p: Json) => (Array.isArray(p.tags) ? (p.tags as unknown[]).map(String).filter(Boolean).slice(0, 30).map((t) => t.slice(0, 60)) : []);
    const options = new Map<string, typeof contactOptions.$inferInsert>();
    for (const p of people) {
      for (const t of tagsOf(p)) options.set(`group:${slug(t)}`, { kind: "group", value: slug(t), label: t, position: 999 });
      const s = str(p.source)?.slice(0, 60);
      if (s) options.set(`lead_source:${s}`, { kind: "lead_source", value: s, label: s, position: 999 });
    }
    if (options.size) await db.insert(contactOptions).values([...options.values()]).onConflictDoNothing();

    const rows = people.map((p) => {
      const emails = list(p, "emails");
      const phones = list(p, "phones");
      const addr = list(p, "addresses")[0];
      const email = str((emails.find((e) => e.isPrimary) ?? emails[0])?.value)?.toLowerCase() ?? null;
      const phone = str((phones.find((e) => e.isPrimary) ?? phones[0])?.value);
      const source = str(p.source);
      const birthday = custom(p, "birthday", "birthdate");
      return {
        firstName: str(p.firstName),
        lastName: str(p.lastName),
        email,
        phone,
        phoneNormalized: normalizePhone(phone),
        leadStatus: str(p.stage),
        leadSource: source,
        source: "Follow Up Boss",
        address: str(addr?.street),
        city: str(addr?.city),
        groups: [...new Set(tagsOf(p).map(slug))],
        ownerId: owners.get(String(p.assignedTo ?? "").trim().toLowerCase()) ?? null,
        price: num(p.price) ? `$${Number(num(p.price)).toLocaleString("en-CA")}` : null,
        timeframe: str(p.timeframe) ?? custom(p, "timeframe"),
        background: str(p.background),
        occupation: custom(p, "occupation", "job"),
        birthday: birthday && date(birthday) ? date(birthday)!.toISOString().slice(0, 10) : birthday,
        kidsNames: custom(p, "kid", "child"),
        pets: custom(p, "pet"),
        referredDeals: custom(p, "referreddeal", "reffereddeal", "refereddeal"),
        referredBy: custom(p, "referredfrom", "refferedfrom", "referedfrom", "referredby", "refferedby"),
        hubspotId: `fub:${p.id}`,
        createdAt: date(p.created) ?? new Date(),
        updatedAt: new Date(),
      };
    });

    // Match the whole page in two queries: by FUB id first, then by email for people added by hand
    // (only rows that aren't already linked to another FUB person, so two FUB people never fight over one row).
    const byKey = new Map<string, string>();
    if (rows.length) {
      const found = await db
        .select({ id: contacts.id, key: contacts.hubspotId })
        .from(contacts)
        .where(inArray(contacts.hubspotId, rows.map((r) => r.hubspotId)));
      for (const f of found) byKey.set(f.key!, f.id);
    }
    const emails = [...new Set(rows.filter((r) => !byKey.has(r.hubspotId) && r.email).map((r) => r.email!))];
    const byEmail = new Map<string, string>();
    if (emails.length) {
      const found = await db
        .select({ id: contacts.id, email: contacts.email })
        .from(contacts)
        .where(and(sql`lower(${contacts.email}) in (${sql.join(emails.map((e) => sql`${e}`), sql`, `)})`, sql`(${contacts.hubspotId} is null or ${contacts.hubspotId} not like 'fub:%')`));
      for (const f of found) if (f.email) byEmail.set(f.email.toLowerCase(), f.id);
    }

    const inserts: typeof rows = [];
    const updates: { id: string; values: (typeof rows)[number] }[] = [];
    for (const r of rows) {
      const id = byKey.get(r.hubspotId) ?? (r.email ? byEmail.get(r.email) : undefined);
      if (id) {
        updates.push({ id, values: r });
        if (r.email) byEmail.delete(r.email); // one hand-added row links to one FUB person
      } else inserts.push(r);
    }
    if (inserts.length) await db.insert(contacts).values(inserts).onConflictDoNothing();
    for (let i = 0; i < updates.length; i += 5) {
      await Promise.all(updates.slice(i, i + 5).map((u) => db.update(contacts).set(u.values).where(eq(contacts.id, u.id))));
    }

    const next = nextCursor(body);
    revalidatePath("/contacts");
    return { ok: true, done: !next || !people.length, cursor: next ?? "", count: people.length, total: total(body), imported: rows.length };
  });
}

// ---------------------------------------------------------------------------------------------------
// Step 2: deals (and any pipeline stages we don't have yet)

function pipelineFor(name: string): PipelineKey {
  const n = name.toLowerCase();
  if (n.includes("nda")) return "ndas";
  if (n.includes("sell") || n.includes("list")) return "sellers";
  return "buyers";
}

async function stageMap() {
  const body = await fub(`/pipelines`);
  const out = new Map<number, { pipeline: PipelineKey; name: string }>();
  for (const p of list(body, "pipelines")) {
    const key = pipelineFor(String(p.name ?? ""));
    for (const s of list(p, "stages")) out.set(Number(s.id), { pipeline: key, name: String(s.name ?? "Stage").trim() });
  }
  return out;
}

async function localStage(pipeline: PipelineKey, name: string) {
  const [found] = await db
    .select({ id: stages.id })
    .from(stages)
    .where(and(eq(stages.pipeline, pipeline), sql`lower(${stages.label}) = ${name.toLowerCase()}`))
    .limit(1);
  if (found) return found.id;
  const [{ max } = { max: 0 }] = await db.select({ max: sql<number>`coalesce(max(${stages.position}), 0)::int` }).from(stages);
  const n = name.toLowerCase();
  const kind = /closed|sold|won/.test(n) ? "won" : /lost|dead|expired|inactive|cancel|terminat/.test(n) ? "lost" : "open";
  const [row] = await db
    .insert(stages)
    .values({ label: name.slice(0, 80), position: max + 1, pipeline, kind, hidden: kind === "lost", probability: kind === "won" ? 1 : kind === "lost" ? 0 : 0.5 })
    .returning({ id: stages.id });
  return row!.id;
}

export async function importFubDeals(cursor: string): Promise<StepResult> {
  return wrap(async () => {
    const fubStages = await stageMap();
    const body = await fub(`/deals?limit=25&includeArchived=1${cursor ? `&next=${encodeURIComponent(cursor)}` : ""}`);
    const rows = list(body, "deals");
    const owners = await userMap();
    let imported = 0;
    for (const d of rows) {
      const fs = fubStages.get(Number(d.stageId)) ?? { pipeline: "buyers" as PipelineKey, name: "New lead" };
      const stageId = await localStage(fs.pipeline, fs.name);
      const peopleIds = list(d, "people").map((p) => `fub:${p.id}`);
      const local = peopleIds.length
        ? await db.select({ id: contacts.id, key: contacts.hubspotId }).from(contacts).where(sql`${contacts.hubspotId} in (${sql.join(peopleIds.map((k) => sql`${k}`), sql`, `)})`)
        : [];
      const ordered = peopleIds.map((k) => local.find((l) => l.key === k)?.id).filter(Boolean) as string[];
      const agent = list(d, "users")[0];
      const commission = num(d.commissionValue) ?? num(d.agentCommission) ?? null;
      const values = {
        name: str(d.name) ?? "Deal",
        stageId,
        contactId: ordered[0] ?? null,
        ownerId: owners.get(String(agent?.name ?? "").trim().toLowerCase()) ?? null,
        price: num(d.price),
        revenueMin: commission,
        revenueMax: commission,
        closeDate: date(d.closeDate) ?? date(d.projectedCloseDate),
        earnestMoneyDue: date(d.earnestMoneyDueDate),
        mutualAcceptance: date(d.mutualAcceptanceDate),
        dueDiligence: date(d.dueDiligenceDate),
        finalWalkthrough: date(d.finalWalkThroughDate),
        possession: date(d.possessionDate),
        teamSplit: num(d.teamCommission) ? `Team commission $${Number(num(d.teamCommission)).toLocaleString("en-CA")}` : null,
        description: str(d.description),
        dealType: dealTypeForPipeline(fs.pipeline),
        stageEnteredAt: date(d.enteredStageAt) ?? new Date(),
        sortOrder: Number(d.orderWeight) || 0,
        hubspotId: `fub:deal:${d.id}`,
        createdAt: date(d.createdAt) ?? new Date(),
        updatedAt: new Date(),
      };
      const [existing] = await db.select({ id: deals.id }).from(deals).where(eq(deals.hubspotId, values.hubspotId)).limit(1);
      let dealId: string;
      if (existing) {
        dealId = existing.id;
        await db.update(deals).set(values).where(eq(deals.id, dealId));
      } else {
        const [row] = await db.insert(deals).values(values).returning({ id: deals.id });
        dealId = row!.id;
        await db.insert(stageHistory).values({ dealId, stageId, enteredAt: values.stageEnteredAt });
      }
      for (const cid of ordered.slice(1)) await db.insert(dealContacts).values({ dealId, contactId: cid }).onConflictDoNothing();
      imported++;
    }
    const next = nextCursor(body);
    revalidatePath("/deals");
    return { ok: true, done: !next || !rows.length, cursor: next ?? "", count: rows.length, total: total(body), imported };
  });
}

// ---------------------------------------------------------------------------------------------------
// Step 3: history (notes, calls, texts) for imported people, a few people per call

export async function importFubHistory(cursor: string): Promise<StepResult> {
  return wrap(async () => {
    const offset = Number(cursor) || 0;
    const batch = await db
      .select({ id: contacts.id, key: contacts.hubspotId, ownerId: contacts.ownerId })
      .from(contacts)
      .where(like(contacts.hubspotId, "fub:%"))
      .orderBy(asc(contacts.createdAt), asc(contacts.id))
      .limit(8)
      .offset(offset);
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(contacts).where(like(contacts.hubspotId, "fub:%"));
    let imported = 0;
    await Promise.all(
      batch.map(async (c) => {
        const pid = c.key!.slice(4);
        const [notes, calls, texts] = await Promise.all([
          fub(`/notes?personId=${pid}&limit=100`).then((b) => list(b, "notes")).catch(() => []),
          fub(`/calls?personId=${pid}&limit=100`).then((b) => list(b, "calls")).catch(() => []),
          fub(`/textMessages?personId=${pid}&limit=100`).then((b) => list(b, "textmessages", "textMessages")).catch(() => []),
        ]);
        const rows: (typeof activities.$inferInsert)[] = [];
        for (const x of notes)
          rows.push({ type: "note", contactId: c.id, ownerId: c.ownerId, subject: str(x.subject), body: str(x.body) ?? "", occurredAt: date(x.created) ?? new Date(), externalId: `fub:note:${x.id}` });
        for (const x of calls)
          rows.push({
            type: "call",
            contactId: c.id,
            ownerId: c.ownerId,
            subject: str(x.outcome) ?? "Call",
            body: str(x.note) ?? "",
            direction: x.isIncoming ? "incoming" : "outgoing",
            occurredAt: date(x.created) ?? new Date(),
            externalId: `fub:call:${x.id}`,
            metadata: { durationSeconds: x.duration ?? null, source: "Follow Up Boss" },
          });
        for (const x of texts)
          rows.push({
            type: "sms",
            contactId: c.id,
            ownerId: c.ownerId,
            body: str(x.message) ?? "",
            direction: x.isIncoming ? "incoming" : "outgoing",
            occurredAt: date(x.created) ?? new Date(),
            externalId: `fub:sms:${x.id}`,
            metadata: { source: "Follow Up Boss" },
          });
        if (rows.length) await db.insert(activities).values(rows).onConflictDoNothing();
        imported += rows.length;
      }),
    );
    const next = offset + batch.length;
    return { ok: true, done: batch.length < 8 || next >= n, cursor: String(next), count: batch.length, total: n, imported };
  });
}

/** Whether the key is set, for the Import page. */
export async function fubImportReady(): Promise<boolean> {
  return !!process.env.FUB_API_KEY;
}

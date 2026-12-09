import { and, asc, eq, gt, isNotNull, isNull, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { normalizePhone } from "@/lib/phone";

/**
 * Keeps Quo's contact list in step with the CRM, so typing a client's name in Quo finds their number
 * (what the HubSpot to Quo integration used to do).
 *
 * - Every CRM contact with a phone number gets a Quo contact. Runs every 2 minutes from
 *   netlify/functions/quo-contacts.mts, a few dozen contacts per run, so the first run works through
 *   the whole list on its own.
 * - No duplicates: before creating, it looks for a Quo contact that already has the same phone number
 *   and links to that one instead. Contacts Quo mirrors from HubSpot don't count, because they
 *   disappear when HubSpot is disconnected from Quo.
 * - Someone already saved in Quo keeps the name they have there; the CRM only adds the phone number
 *   or email if missing. Contacts the CRM created in Quo follow CRM edits to the name, email and phone.
 * - Nothing is ever deleted in Quo.
 */

const API = process.env.QUO_API_BASE || "https://api.openphone.com/v1";
const SOURCE = "crm-template";
/** Stop starting new contacts after this long, so a run stays well inside the function time limit. */
const BUDGET_MS = 15_000;

type Item = { id?: string; name: string; value: string | null };
type QuoContact = {
  id: string;
  externalId: string | null;
  source: string | null;
  defaultFields: {
    firstName: string | null;
    lastName: string | null;
    company: string | null;
    role: string | null;
    emails: Item[];
    phoneNumbers: Item[];
  };
  customFields: { id?: string; key?: string; name?: string; type?: string; value: unknown }[];
};

class QuoError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function quo<T>(path: string, init: RequestInit = {}, attempt = 0): Promise<T> {
  const key = process.env.QUO_API_KEY;
  if (!key) throw new QuoError(0, "QUO_API_KEY is not set");
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: key, "Content-Type": "application/json", ...init.headers },
    cache: "no-store",
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 3) {
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    return quo<T>(path, init, attempt + 1);
  }
  if (!res.ok) throw new QuoError(res.status, `Quo ${res.status} on ${init.method ?? "GET"} ${path}: ${(await res.text()).slice(0, 300)}`);
  return res.json() as Promise<T>;
}

/** Every Quo contact, keyed by each of its phone numbers (E.164). Cached briefly between runs. */
let phoneIndex: { at: number; map: Map<string, QuoContact> } | null = null;
async function quoContactsByPhone(): Promise<Map<string, QuoContact>> {
  if (phoneIndex && Date.now() - phoneIndex.at < 10 * 60_000) return phoneIndex.map;
  const map = new Map<string, QuoContact>();
  let pageToken: string | null = null;
  do {
    const qs = new URLSearchParams({ maxResults: "50" });
    if (pageToken) qs.set("pageToken", pageToken);
    const page: { data: QuoContact[]; nextPageToken: string | null } = await quo(`/contacts?${qs}`);
    for (const c of page.data) {
      // Skip contacts mirrored from another integration (HubSpot shows as "openphone-hubspot"): they
      // vanish when that integration is disconnected, so the CRM keeps its own instead.
      if (c.source?.startsWith("openphone-")) continue;
      for (const p of c.defaultFields?.phoneNumbers ?? []) {
        const n = normalizePhone(p.value);
        // Keep the oldest match (pages come newest first) unless a CRM-made one exists.
        if (n && (c.source === SOURCE || map.get(n)?.source !== SOURCE)) map.set(n, c);
      }
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  phoneIndex = { at: Date.now(), map };
  return map;
}

type Contact = typeof schema.contacts.$inferSelect;
type Synced = { firstName: string; lastName: string | null; email: string | null; phone: string };

function wanted(c: Contact): Synced | null {
  const phone = c.phoneNormalized ?? normalizePhone(c.phone);
  if (!phone) return null;
  const email = c.email?.trim().toLowerCase() || null;
  const first = c.firstName?.trim() || null;
  const last = c.lastName?.trim() || null;
  // Quo needs a first name; fall back to the last name, the email, then the number itself.
  return { firstName: first ?? last ?? email ?? c.phone ?? phone, lastName: first ? last : null, email, phone };
}

const keyOf = (s: Synced) => JSON.stringify([s.firstName, s.lastName, s.email, s.phone]);
const parseKey = (k: string | null): Synced | null => {
  try {
    const [firstName, lastName, email, phone] = JSON.parse(k ?? "") as [string, string | null, string | null, string];
    return { firstName, lastName, email, phone };
  } catch {
    return null;
  }
};

function crmUrl(id: string) {
  const base = process.env.URL || process.env.AUTH_URL?.replace(/\/api\/auth\/?$/, "");
  return base ? `${base}/contacts/${id}` : undefined;
}

/** Update an existing Quo contact. PATCH replaces lists, so everything already there is sent back. */
async function updateQuo(q: QuoContact, want: Synced, before: Synced | null) {
  const f = q.defaultFields;
  const ours = q.source === SOURCE;
  const samePhone = (v: string | null, p: string | null) => !!p && normalizePhone(v) === p;
  const sameEmail = (v: string | null, e: string | null) => !!e && (v ?? "").trim().toLowerCase() === e;

  let phones = (f.phoneNumbers ?? []).map(({ id, name, value }) => ({ id, name, value }));
  // When the CRM number changed, drop the old one from contacts the CRM made.
  if (ours && before && before.phone !== want.phone) phones = phones.filter((p) => !samePhone(p.value, before.phone));
  if (!phones.some((p) => samePhone(p.value, want.phone))) phones.push({ id: undefined, name: "Phone", value: want.phone });

  let emails = (f.emails ?? []).map(({ id, name, value }) => ({ id, name, value }));
  if (ours && before?.email && before.email !== want.email) emails = emails.filter((e) => !sameEmail(e.value, before.email));
  if (want.email && !emails.some((e) => sameEmail(e.value, want.email))) emails.push({ id: undefined, name: "Email", value: want.email });

  const named = !!(f.firstName?.trim() || f.lastName?.trim());
  const body = {
    defaultFields: {
      firstName: ours || !named ? want.firstName : f.firstName,
      lastName: ours || !named ? want.lastName : f.lastName,
      company: f.company,
      role: f.role,
      phoneNumbers: phones.map((p) => (p.id ? p : { name: p.name, value: p.value })),
      emails: emails.map((e) => (e.id ? e : { name: e.name, value: e.value })),
    },
    customFields: (q.customFields ?? [])
      .filter((c) => c.value !== null && c.value !== undefined && c.key)
      .map((c) => ({ ...(c.id ? { id: c.id } : {}), key: c.key, value: c.value })),
  };
  const unchanged =
    body.defaultFields.firstName === f.firstName &&
    body.defaultFields.lastName === f.lastName &&
    phones.length === (f.phoneNumbers ?? []).length &&
    emails.length === (f.emails ?? []).length &&
    phones.every((p) => p.id) &&
    emails.every((e) => e.id);
  if (unchanged) return;
  await quo(`/contacts/${q.id}`, { method: "PATCH", body: JSON.stringify(body) });
}

async function syncOne(c: Contact): Promise<"created" | "linked" | "updated" | "skipped"> {
  const want = wanted(c);
  const now = new Date();
  if (!want) return "skipped";
  const key = keyOf(want);
  if (c.quoContactId && c.quoSyncKey === key) {
    await db.update(schema.contacts).set({ quoSyncedAt: now }).where(eq(schema.contacts.id, c.id));
    return "skipped";
  }

  let existing: QuoContact | null = null;
  if (c.quoContactId) {
    try {
      existing = (await quo<{ data: QuoContact }>(`/contacts/${c.quoContactId}`)).data;
    } catch (e) {
      if (!(e instanceof QuoError && e.status === 404)) throw e;
    }
  }
  let result: "linked" | "updated" | "created" = "updated";
  if (!existing) {
    existing = (await quoContactsByPhone()).get(want.phone) ?? null;
    result = "linked";
  }

  if (existing) {
    await updateQuo(existing, want, existing.id === c.quoContactId ? parseKey(c.quoSyncKey) : null);
  } else {
    const url = crmUrl(c.id);
    const { data } = await quo<{ data: QuoContact }>("/contacts", {
      method: "POST",
      body: JSON.stringify({
        externalId: c.id,
        source: SOURCE,
        ...(url ? { sourceUrl: url } : {}),
        defaultFields: {
          firstName: want.firstName,
          ...(want.lastName ? { lastName: want.lastName } : {}),
          phoneNumbers: [{ name: "Phone", value: want.phone }],
          ...(want.email ? { emails: [{ name: "Email", value: want.email }] } : {}),
        },
      }),
    });
    existing = data;
    result = "created";
    phoneIndex?.map.set(want.phone, data);
  }
  // updatedAt is left alone so syncing doesn't look like an edit.
  await db.update(schema.contacts).set({ quoContactId: existing.id, quoSyncKey: key, quoSyncedAt: now }).where(eq(schema.contacts.id, c.id));
  return result;
}

/** Push new and changed contacts to Quo. Called every 2 minutes by netlify/functions/quo-contacts.mts. */
export async function syncContactsToQuo(limit = 40) {
  const out = { created: 0, linked: 0, updated: 0, skipped: 0, errors: [] as string[], remaining: false };
  if (!process.env.QUO_API_KEY) return { ...out, errors: ["QUO_API_KEY is not set"] };
  const { contacts } = schema;
  const due = await db
    .select()
    .from(contacts)
    .where(and(isNotNull(contacts.phoneNormalized), or(isNull(contacts.quoSyncedAt), gt(contacts.updatedAt, contacts.quoSyncedAt))))
    .orderBy(asc(contacts.updatedAt))
    .limit(limit);
  const started = Date.now();
  for (const c of due) {
    if (Date.now() - started > BUDGET_MS) {
      out.remaining = true;
      break;
    }
    try {
      out[await syncOne(c)]++;
    } catch (e) {
      out.errors.push(`${c.id}: ${e instanceof Error ? e.message : String(e)}`);
      // A 4xx for this one contact (bad number, etc.): mark it so it isn't retried every run.
      if (e instanceof QuoError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) {
        await db.update(contacts).set({ quoSyncedAt: new Date() }).where(eq(contacts.id, c.id));
      }
      if (e instanceof QuoError && e.status === 401) break;
    }
  }
  if (due.length === limit) out.remaining = true;
  return out;
}

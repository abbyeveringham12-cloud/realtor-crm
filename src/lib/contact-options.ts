import { asc, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { LEAD_SOURCES, LEAD_STATUSES } from "@/components/contact-form";
import { CONTACT_GROUPS, type GroupOption } from "@/lib/groups";

export type OptionKind = "group" | "lead_source" | "lead_status";
export type EditableOption = { id: string | null; value: string; label: string };
export type ContactOptionLists = { groups: EditableOption[]; leadSources: EditableOption[]; stages: EditableOption[]; editable: boolean };

/** Built-in person stages, then any added in the app (contact_options kind "lead_status"). Built-ins can't be renamed or removed. */
const withBuiltInStages = (added: EditableOption[]): EditableOption[] => [
  ...LEAD_STATUSES.map((s) => ({ id: null, value: s, label: s })),
  ...added.filter((a) => !LEAD_STATUSES.some((s) => s.toLowerCase() === a.value.toLowerCase())),
];

const fallback = (): ContactOptionLists => ({
  groups: CONTACT_GROUPS.map((g) => ({ id: null, ...g })),
  leadSources: LEAD_SOURCES.map((s) => ({ id: null, value: s, label: s })),
  stages: withBuiltInStages([]),
  editable: false,
});

/** True when the error is "relation contact_options does not exist" (database update not run yet). */
export const isMissingTable = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "42P01" || err?.cause?.code === "42P01";
};

/**
 * The editable Groups and Lead source lists. Falls back to the built-in lists (not editable) until the
 * contact_options table exists.
 */
export async function getContactOptions(): Promise<ContactOptionLists> {
  try {
    const rows = await db
      .select()
      .from(schema.contactOptions)
      .orderBy(asc(schema.contactOptions.position), sql`lower(${schema.contactOptions.label})`);
    const pick = (kind: OptionKind) => rows.filter((r) => r.kind === kind).map((r) => ({ id: r.id, value: r.value, label: r.label }));
    return { groups: pick("group"), leadSources: pick("lead_source"), stages: withBuiltInStages(pick("lead_status")), editable: true };
  } catch (e) {
    if (isMissingTable(e)) return fallback();
    throw e;
  }
}

export const toGroupOptions = (l: ContactOptionLists): GroupOption[] => l.groups.map((g) => ({ value: g.value, label: g.label }));

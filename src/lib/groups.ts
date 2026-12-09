import { contactGroups } from "@brand";

/**
 * Contact groups, used to filter contacts and to send a template to everyone in a group.
 * The list itself lives in the contact_options table (see lib/contact-options) and can be edited from a
 * contact page; these are the starting groups, also used if that table isn't there yet.
 */
export const CONTACT_GROUPS = contactGroups;

/** A group is stored on contacts as its value: a short lower-case slug. */
export type ContactGroup = string;
export type GroupOption = { value: string; label: string };

export const isContactGroup = (v: unknown): v is ContactGroup => typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,59}$/.test(v);
export const groupLabel = (v: string, options: GroupOption[] = CONTACT_GROUPS) =>
  options.find((g) => g.value === v)?.label ?? v.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

/**
 * Who a template is addressed to: picked contacts, whole groups, and the contacts on every deal in
 * the picked pipeline stages (stage ids). Saved with the template only on Save.
 */
/** emails: typed addresses of people who aren't CRM contacts. */
export type TemplateRecipients = { contactIds: string[]; groups: ContactGroup[]; stages?: string[]; emails?: string[] };

/** Id prefix for a typed email address (not a CRM contact) in template recipient lists. */
export const TYPED_PREFIX = "email:";

/** A typed address shown as a recipient bubble. */
export function typedContact(address: string) {
  const a = address.trim().toLowerCase();
  return { id: `${TYPED_PREFIX}${a}`, name: a, detail: a as string | null };
}
export const isTyped = (c: { id: string }) => c.id.startsWith(TYPED_PREFIX);

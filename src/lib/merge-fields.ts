/** Merge fields usable in email and text templates, e.g. "Hi {first_name}," */
export const MERGE_FIELDS = [
  { key: "first_name", label: "First name", fallback: "there" },
  { key: "last_name", label: "Last name", fallback: "" },
  { key: "full_name", label: "Full name", fallback: "" },
  { key: "email", label: "Email", fallback: "" },
  { key: "phone", label: "Phone", fallback: "" },
  { key: "city", label: "City", fallback: "" },
  { key: "deal_name", label: "Deal name", fallback: "" },
  { key: "my_first_name", label: "My first name", fallback: "" },
  { key: "my_name", label: "My full name", fallback: "" },
] as const;

export type MergeValues = Partial<Record<(typeof MERGE_FIELDS)[number]["key"], string | null>>;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * Replace {field} tokens (case-insensitive, spaces allowed: "{ First Name }") with the record's values.
 * Missing values use the field's fallback ("Hi there," when there's no first name), or one typed after a
 * bar: "{first_name|friend}". Unknown tokens stay as typed.
 */
export function fillMergeFields(text: string, values: MergeValues, opts: { html?: boolean } = {}) {
  return text.replace(/\{\s*([a-z_ ]+?)\s*(?:\|([^{}|]{0,60}))?\}/gi, (match, raw: string, typed?: string) => {
    const key = raw.toLowerCase().replace(/\s+/g, "_");
    const field = MERGE_FIELDS.find((f) => f.key === key);
    if (!field) return match;
    const fallback = typed !== undefined ? typed.trim() : field.fallback;
    const v = values[field.key]?.trim() || fallback;
    return opts.html ? esc(v) : v;
  });
}

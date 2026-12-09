/**
 * Merge fields for agreement templates, and the starting agreement. Shared by the server
 * and the compose screen, so nothing here may import server-only code.
 */
import { brand, terms } from "@brand";

export type AgreementFieldKey =
  | "effective_date"
  | "client_names"
  | "services"
  | "fee"
  | "client_address"
  | "client_email"
  | "company_address"
  | "company_email";

export const AGREEMENT_FIELDS: { key: AgreementFieldKey; label: string; hint?: string; multiline?: boolean; auto?: boolean }[] = [
  { key: "effective_date", label: "Agreement date" },
  { key: "client_names", label: "Client name(s)", hint: "Filled from the people signing" },
  { key: "services", label: "Services", hint: "One per line", multiline: true },
  { key: "fee", label: "Fee" },
  { key: "client_address", label: "Client address" },
  { key: "client_email", label: "Client email", hint: "Filled from the first signer" },
  { key: "company_address", label: `${brand.name} address` },
  { key: "company_email", label: `${brand.name} email` },
];

export type AgreementFieldValues = Partial<Record<AgreementFieldKey, string>>;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const BLANK = "____________________";

/** "Jane Smith", "Jane Smith and John Smith", "A, B and C". */
export function joinNames(names: string[]) {
  const n = names.map((s) => s.trim()).filter(Boolean);
  if (n.length <= 1) return n[0] ?? "";
  return `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

/** Replace {field} placeholders with the values (HTML-escaped). Blank values become a fill-in line. */
export function fillAgreement(html: string, values: AgreementFieldValues) {
  return html.replace(/\{([a-z_]+)\}/g, (m, key: string) => {
    if (!AGREEMENT_FIELDS.some((f) => f.key === key)) return m;
    const v = (values[key as AgreementFieldKey] ?? "").trim();
    if (!v) return BLANK;
    if (key === "services") {
      const lines = v.split(/\n+/).map((l) => l.trim()).filter(Boolean);
      return lines.map((l, i) => `${lines.length > 1 ? `(${String.fromCharCode(97 + i)}) ` : ""}${esc(l)}`).join("<br>");
    }
    return esc(v);
  });
}

/** Placeholders still left in a document (e.g. a field typed into the editor by hand). */
export const unfilledFields = (html: string) => [...new Set([...html.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]))].filter((k) => AGREEMENT_FIELDS.some((f) => f.key === k));

export const DEFAULT_AGREEMENT_NAME = terms.agreementName;

/**
 * A short starter agreement with merge fields. Replace it with your own (Agreements > Agreement templates,
 * where you can also upload a Word file). The signature block is added by the CRM, so it isn't in the text.
 * This is a placeholder, not legal advice: have a lawyer review the agreement you actually use.
 */
export const DEFAULT_AGREEMENT_HTML = `<h1 style="text-align: center">${terms.agreementName}</h1>
<p><b>THIS AGREEMENT</b> (the "Agreement") is dated <b>{effective_date}</b> (the "Effective Date")</p>
<p><b>BETWEEN:</b> {client_names} (the "Client")</p>
<p><b>- AND -</b></p>
<p><b>${brand.legalName.toUpperCase()}</b> (the "${terms.companyRole}")</p>
<h2>Services</h2>
<p>1. The ${terms.companyRole} will provide the following services to the Client:</p>
<p>{services}</p>
<h2>Fees</h2>
<p>2. The Client will pay the ${terms.companyRole}: {fee}.</p>
<h2>Term and termination</h2>
<p>3. This Agreement starts on the Effective Date and continues until either party ends it with 30 days' written notice to the other.</p>
<h2>Notices</h2>
<p>4. Notices go to the Client at {client_address} ({client_email}) and to the ${terms.companyRole} at {company_address} ({company_email}).</p>
<h2>Counterparts and e-signatures</h2>
<p>5. This Agreement may be signed in counterparts and electronically. Electronic signatures have the same effect as handwritten signatures.</p>`;

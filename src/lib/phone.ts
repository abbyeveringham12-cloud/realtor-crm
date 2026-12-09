/**
 * Normalises a phone number to E.164 so numbers typed as "(403) 555-0100", "403.555.0100"
 * or "+1 403 555 0100" all match. Assumes North America (+1) for 10-digit numbers.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  if (trimmed.startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return `+${digits}`;
}

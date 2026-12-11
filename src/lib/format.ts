import { brand } from "@brand";
export function fullName(c: { firstName: string | null; lastName: string | null; email?: string | null }) {
  const n = [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
  return n || c.email || "Unnamed contact";
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function relative(date: Date | string | null | undefined) {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  const diffDays = Math.round((d.getTime() - Date.now()) / 86_400_000);
  if (Math.abs(diffDays) < 1) {
    const diffHours = Math.round((d.getTime() - Date.now()) / 3_600_000);
    return Math.abs(diffHours) < 1 ? "just now" : rtf.format(diffHours, "hour");
  }
  if (Math.abs(diffDays) < 30) return rtf.format(diffDays, "day");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function daysSince(date: Date | string | null | undefined) {
  if (!date) return 0;
  const d = typeof date === "string" ? new Date(date) : date;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86_400_000));
}

export function dateTime(date: Date | string | null | undefined) {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function money(v: string | number | null | undefined) {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "string" ? Number(v) : v;
  if (!Number.isFinite(n) || n === 0) return null;
  return n.toLocaleString(brand.currency === "CAD" ? "en-CA" : "en-US", { style: "currency", currency: brand.currency, maximumFractionDigits: 0 });
}

/** Times are shown in the business's time zone, like HubSpot ("Today at 3:26 PM MST"). */
export const APP_TIME_ZONE = process.env.NEXT_PUBLIC_TIME_ZONE || brand.timeZone;

export function hubspotDate(date: Date | string | null | undefined) {
  if (!date) return "--";
  const d = typeof date === "string" ? new Date(date) : date;
  const day = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE });
  const time = d.toLocaleTimeString("en-US", { timeZone: APP_TIME_ZONE, hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  if (day(d) === day(new Date())) return `Today at ${time}`;
  if (day(d) === day(new Date(Date.now() - 86_400_000))) return `Yesterday at ${time}`;
  const date_ = d.toLocaleDateString("en-US", { timeZone: APP_TIME_ZONE, month: "short", day: "numeric", year: "numeric" });
  return `${date_} ${time}`;
}

/** Steady, friendly avatar colour per name (same name, same colour). */
const AVATAR_COLORS = ["#e57d6b", "#5b8def", "#2e9e5b", "#a073d9", "#e0a238", "#1590a8", "#d9668f", "#5f7d95"];
export function avatarColor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length]!;
}

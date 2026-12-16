import type { QuickResult } from "./deal-contact-actions";

/** One thing picked from the top search bar: a contact, a deal, or a full-results search for some text. */
export type RecentSearch = QuickResult | { kind: "query"; id: string; name: string; detail: null };

const KEY = "crm.recentSearches.v1";
const MAX = 6;

/** Last few picks from the header search, newest first. Kept in this browser only. */
export function loadRecent(): RecentSearch[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? (v as RecentSearch[]).filter((r) => r && r.kind && r.id && r.name).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/** Put `item` at the top of the recent list (dropping any older copy of it), keeping the newest 6. */
export function saveRecent(item: RecentSearch) {
  try {
    const rest = loadRecent().filter((r) => !(r.kind === item.kind && r.id === item.id));
    window.localStorage.setItem(KEY, JSON.stringify([item, ...rest].slice(0, MAX)));
  } catch {
    // Storage full or blocked: recent searches are a nicety, so skip quietly.
  }
}

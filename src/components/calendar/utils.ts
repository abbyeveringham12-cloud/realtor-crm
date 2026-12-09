import { brand } from "@brand";
import type { CalEvent } from "@/lib/google-calendar";

export type View = "3day" | "day" | "week" | "month" | "year";

export const HOUR = 48; // pixels per hour in the day/week grids
export const SNAP = 15; // minutes

/** Google Calendar's event colours (colorId 1-11). */
export const EVENT_COLORS: Record<string, { name: string; hex: string }> = {
  "1": { name: "Lavender", hex: "#7986cb" },
  "2": { name: "Sage", hex: "#33b679" },
  "3": { name: "Grape", hex: "#8e24aa" },
  "4": { name: "Flamingo", hex: "#e67c73" },
  "5": { name: "Banana", hex: "#f6bf26" },
  "6": { name: "Tangerine", hex: "#f4511e" },
  "7": { name: "Peacock", hex: "#039be5" },
  "8": { name: "Graphite", hex: "#616161" },
  "9": { name: "Blueberry", hex: "#3f51b5" },
  "10": { name: "Basil", hex: "#0b8043" },
  "11": { name: "Tomato", hex: "#d50000" },
};

/** Colours offered for a whole calendar: Google's set plus a few extras. */
export const CALENDAR_SWATCHES = ["#d50000", "#e67c73", "#f4511e", "#f6bf26", "#33b679", "#0b8043", "#039be5", brand.colors.primary, "#3f51b5", brand.colors.dark, "#7986cb", "#8e24aa", brand.colors.accent, "#616161"];

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const startOfWeek = (d: Date) => addDays(startOfDay(d), -d.getDay());
export const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();
export const atMinutes = (day: Date, min: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, min);
export const snap = (min: number) => Math.round(min / SNAP) * SNAP;

/** All-day dates come as YYYY-MM-DD and mean local midnight. */
export function parseWhen(s: string, allDay: boolean) {
  if (allDay || /^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.slice(0, 10).split("-").map(Number);
    return new Date(y!, m! - 1, d!);
  }
  return new Date(s);
}

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "9am", "9:30am", like Google Calendar. */
export function fmtTime(d: Date) {
  const h = d.getHours();
  const m = d.getMinutes();
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}

export const fmtRange = (a: Date, b: Date) => {
  const sameHalf = a.getHours() < 12 === b.getHours() < 12;
  const first = fmtTime(a);
  return `${sameHalf ? first.replace(/[ap]m$/, "") : first} – ${fmtTime(b)}`;
};

export const fmtHour = (h: number) => (h === 0 ? "" : `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`);

/** Dark or white text, whichever reads better on the colour. */
export function textOn(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 170 ? "#1f2937" : "#ffffff";
}

/** The range of days a view shows, for fetching. */
export function viewRange(view: View, anchor: Date): { from: Date; to: Date; days: Date[] } {
  const a = startOfDay(anchor);
  if (view === "day") return { from: a, to: addDays(a, 1), days: [a] };
  if (view === "3day") return { from: a, to: addDays(a, 3), days: [a, addDays(a, 1), addDays(a, 2)] };
  if (view === "week") {
    const s = startOfWeek(a);
    return { from: s, to: addDays(s, 7), days: Array.from({ length: 7 }, (_, i) => addDays(s, i)) };
  }
  if (view === "month") {
    const s = startOfWeek(new Date(a.getFullYear(), a.getMonth(), 1));
    return { from: s, to: addDays(s, 42), days: Array.from({ length: 42 }, (_, i) => addDays(s, i)) };
  }
  const s = new Date(a.getFullYear(), 0, 1);
  return { from: s, to: new Date(a.getFullYear() + 1, 0, 1), days: [] };
}

export function stepAnchor(view: View, anchor: Date, dir: 1 | -1) {
  if (view === "day") return addDays(anchor, dir);
  if (view === "3day") return addDays(anchor, 3 * dir);
  if (view === "week") return addDays(anchor, 7 * dir);
  if (view === "month") return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
  return new Date(anchor.getFullYear() + dir, 0, 1);
}

export function viewTitle(view: View, anchor: Date) {
  const { days } = viewRange(view, anchor);
  if (view === "year") return String(anchor.getFullYear());
  if (view === "month") return anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  if (view === "day") return anchor.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const a = days[0]!, b = days[days.length - 1]!;
  if (a.getMonth() === b.getMonth()) return `${a.toLocaleDateString("en-US", { month: "long" })} ${a.getDate()} – ${b.getDate()}, ${b.getFullYear()}`;
  if (a.getFullYear() === b.getFullYear())
    return `${a.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${b.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${b.getFullYear()}`;
  return `${a.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} – ${b.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
}

export type Shown = CalEvent & { s: Date; e: Date; color: string; editable: boolean; key: string };

/** Timed events shown in the hour grid (all-day and 24 h+ events go in the all-day row). */
export const isAllDayRow = (ev: Shown) => ev.allDay || +ev.e - +ev.s >= 24 * 3600000;

/** Events overlapping a day, clipped to it, with side-by-side columns for overlaps. */
export function layoutDay(events: Shown[], day: Date) {
  const dayStart = +startOfDay(day);
  const dayEnd = +addDays(day, 1);
  const items = events
    .filter((ev) => !isAllDayRow(ev) && +ev.s < dayEnd && +ev.e > dayStart)
    .map((ev) => {
      const top = Math.max(0, (+ev.s - dayStart) / 60000);
      const bottom = Math.min(24 * 60, (+ev.e - dayStart) / 60000);
      return { ev, top, bottom: Math.max(bottom, top + 15), col: 0, cols: 1 };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  let cluster: typeof items = [];
  let clusterEnd = -1;
  const flush = () => {
    const ends: number[] = [];
    for (const it of cluster) {
      let c = ends.findIndex((end) => end <= it.top);
      if (c === -1) {
        c = ends.length;
        ends.push(it.bottom);
      } else ends[c] = it.bottom;
      it.col = c;
    }
    for (const it of cluster) it.cols = ends.length;
    cluster = [];
  };
  for (const it of items) {
    if (it.top >= clusterEnd && cluster.length) flush();
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.bottom);
  }
  if (cluster.length) flush();
  return items;
}

export const coversDay = (ev: Shown, day: Date) => {
  const a = +startOfDay(day), b = +addDays(day, 1);
  return +ev.s < b && +ev.e > a;
};

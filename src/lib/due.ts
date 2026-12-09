/** Due-date presets for the task panel, HubSpot style ("In 3 business days (Thursday)"). Runs in the browser. */

const WEEKDAY = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long" });
const SHORT = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function addBusinessDays(from: Date, n: number) {
  const d = new Date(from);
  let left = n;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) left--;
  }
  return d;
}

export type DuePreset = { key: string; label: string; date: Date };

export function duePresets(now = new Date()): DuePreset[] {
  const plus = (f: (d: Date) => void) => {
    const d = new Date(now);
    f(d);
    return d;
  };
  const b2 = addBusinessDays(now, 2);
  const b3 = addBusinessDays(now, 3);
  const w1 = plus((d) => d.setDate(d.getDate() + 7));
  const w2 = plus((d) => d.setDate(d.getDate() + 14));
  const m1 = plus((d) => d.setMonth(d.getMonth() + 1));
  const m3 = plus((d) => d.setMonth(d.getMonth() + 3));
  return [
    { key: "today", label: `Today (${WEEKDAY(now)})`, date: new Date(now) },
    { key: "tomorrow", label: `Tomorrow (${WEEKDAY(plus((d) => d.setDate(d.getDate() + 1)))})`, date: plus((d) => d.setDate(d.getDate() + 1)) },
    { key: "b2", label: `In 2 business days (${WEEKDAY(b2)})`, date: b2 },
    { key: "b3", label: `In 3 business days (${WEEKDAY(b3)})`, date: b3 },
    { key: "w1", label: `In 1 week (${SHORT(w1)})`, date: w1 },
    { key: "w2", label: `In 2 weeks (${SHORT(w2)})`, date: w2 },
    { key: "m1", label: `In 1 month (${SHORT(m1)})`, date: m1 },
    { key: "m3", label: `In 3 months (${SHORT(m3)})`, date: m3 },
  ];
}

/** yyyy-mm-dd in local time, for <input type="date">. */
export function ymd(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** hh:mm in local time, for <input type="time">. */
export function hm(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Local date + time strings to an ISO timestamp. */
export function combine(date: string, time: string) {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = (time || "08:00").split(":").map(Number);
  return new Date(y!, m! - 1, d!, h, min).toISOString();
}

export function friendlyDate(date: string) {
  if (!date) return "No due date";
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(y!, m! - 1, d!);
  const today = new Date();
  const diff = Math.round((dt.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: dt.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

export function friendlyTime(time: string) {
  const [h, m] = time.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export const REMINDERS = [
  { key: "", label: "No reminder", minutes: null },
  { key: "0", label: "At task due time", minutes: 0 },
  { key: "15", label: "15 minutes before", minutes: 15 },
  { key: "30", label: "30 minutes before", minutes: 30 },
  { key: "60", label: "1 hour before", minutes: 60 },
  { key: "1440", label: "1 day before", minutes: 1440 },
  { key: "10080", label: "1 week before", minutes: 10080 },
] as const;

export const REPEATS = [
  { key: "1:day", label: "Daily" },
  { key: "1:week", label: "Weekly" },
  { key: "2:week", label: "Every 2 weeks" },
  { key: "1:month", label: "Monthly" },
  { key: "3:month", label: "Every 3 months" },
  { key: "6:month", label: "Every 6 months" },
  { key: "1:year", label: "Yearly" },
] as const;

export const TASK_TYPES = [
  { key: "todo", label: "To-do" },
  { key: "call", label: "Call" },
  { key: "email", label: "Email" },
] as const;

export const PRIORITIES = [
  { key: "", label: "None", dot: "bg-slate-300" },
  { key: "low", label: "Low", dot: "bg-sky-400" },
  { key: "medium", label: "Medium", dot: "bg-amber-400" },
  { key: "high", label: "High", dot: "bg-red-500" },
] as const;

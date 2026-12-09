import { NextResponse } from "next/server";
import { ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { hasCalendarAccess, hasCalendarListAccess } from "@/lib/gmail";
import { listCalendars } from "@/lib/google-calendar";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export type CalendarInfo = {
  id: string;
  name: string;
  color: string;
  /** owner / writer can add and change events; reader / freeBusyReader can only look. "team" = a teammate, access unknown until loaded. */
  accessRole: string;
  primary: boolean;
  /** A CRM teammate's calendar (Settings > Team). */
  team: boolean;
  /** Ticked in the user's Google Calendar, so shown by default. */
  selected: boolean;
};

/** The dashboard calendar's list of calendars: the user's Google calendars, plus each teammate's. */
export async function GET() {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!hasCalendarAccess(me)) return NextResponse.json({ connected: false, calendars: [] });

  const calendars: CalendarInfo[] = [];
  const listAccess = hasCalendarListAccess(me);
  let error: string | null = null;
  if (listAccess) {
    try {
      for (const c of await listCalendars(me)) calendars.push({ ...c, team: false });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  if (!calendars.some((c) => c.primary)) {
    calendars.unshift({ id: me.gmailAddress ?? me.email, name: me.name, color: "#d50000", accessRole: "owner", primary: true, team: false, selected: true });
  }
  const teammates = await db.select({ email: schema.users.email, name: schema.users.name, gmail: schema.users.gmailAddress }).from(schema.users).where(ne(schema.users.id, me.id));
  for (const t of teammates) {
    const ids = [t.email, t.gmail].filter(Boolean).map((x) => x!.toLowerCase());
    const existing = calendars.find((c) => ids.includes(c.id.toLowerCase()));
    if (existing) {
      existing.team = true;
      if (existing.name.includes("@") && t.name && !t.name.includes("@")) existing.name = t.name;
    } else {
      calendars.push({ id: t.gmail ?? t.email, name: t.name && !t.name.includes("@") ? t.name : t.email, color: "#3f51b5", accessRole: "team", primary: false, team: true, selected: true });
    }
  }
  return NextResponse.json({ connected: true, listAccess, calendars, error });
}

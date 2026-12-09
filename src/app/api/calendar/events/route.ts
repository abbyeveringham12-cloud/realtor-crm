import { NextResponse, type NextRequest } from "next/server";
import { hasCalendarAccess } from "@/lib/gmail";
import { createEvent, deleteEvent, getEvent, listEvents, moveEvent, updateEvent, type EventInput } from "@/lib/google-calendar";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function me() {
  const u = await currentUser();
  if (!u) return { error: NextResponse.json({ error: "Not signed in" }, { status: 401 }) };
  if (!hasCalendarAccess(u)) return { error: NextResponse.json({ error: "Connect Google Calendar in Settings first." }, { status: 400 }) };
  return { u };
}

/** GET ?from=ISO&to=ISO&ids=a,b,c : events on each calendar (busy blocks where only free/busy is shared). */
export async function GET(req: NextRequest) {
  const { u, error } = await me();
  if (error) return error;
  const p = req.nextUrl.searchParams;
  const from = new Date(p.get("from") ?? "");
  const to = new Date(p.get("to") ?? "");
  if (isNaN(+from) || isNaN(+to) || +to <= +from || +to - +from > 400 * 86400000) return NextResponse.json({ error: "Bad date range" }, { status: 400 });
  const ids = (p.get("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 25);
  const results = await Promise.all(
    ids.map(async (id) => {
      try {
        const r = await listEvents(u, id, from, to);
        return { id, ok: true as const, busyOnly: r.busyOnly, events: r.events };
      } catch (e) {
        return { id, ok: false as const, error: errorText(e), events: [] };
      }
    }),
  );
  return NextResponse.json({ calendars: results.map(({ events: _e, ...r }) => r), events: results.flatMap((r) => r.events) });
}

type Body = EventInput & { calendarId: string; eventId?: string; moveTo?: string; scope?: "this" | "all"; originalStart?: string; instance?: boolean };

/** POST: add an event. */
export async function POST(req: NextRequest) {
  const { u, error } = await me();
  if (error) return error;
  const b = (await req.json()) as Body;
  if (!b.calendarId || !b.start || !b.end) return NextResponse.json({ error: "Missing calendar or time" }, { status: 400 });
  try {
    const { calendarId, eventId: _id, moveTo: _m, scope: _s, originalStart: _o, instance: _i, ...input } = b;
    return NextResponse.json({ event: await createEvent(u, calendarId, { ...input, title: input.title?.trim() || "(No title)" }) });
  } catch (e) {
    return NextResponse.json({ error: errorText(e) }, { status: 502 });
  }
}

/**
 * PATCH: change an event. scope "all" on a repeating event changes the whole series; a time change then
 * shifts every event in the series by the same amount.
 */
export async function PATCH(req: NextRequest) {
  const { u, error } = await me();
  if (error) return error;
  const b = (await req.json()) as Body & { hasMeet?: boolean; hadGuests?: boolean };
  if (!b.calendarId || !b.eventId) return NextResponse.json({ error: "Missing event" }, { status: 400 });
  try {
    const { calendarId, eventId, moveTo, scope, originalStart, hasMeet, hadGuests, instance, ...input } = b;
    let targetId = eventId;
    const patch: EventInput = { ...input };
    if (scope === "all") {
      const one = await getEvent(u, calendarId, eventId);
      if (one.recurringEventId) {
        targetId = one.recurringEventId;
        const series = await getEvent(u, calendarId, targetId);
        if (patch.start && patch.end && originalStart && !patch.allDay) {
          const shift = +new Date(patch.start) - +new Date(originalStart);
          const length = +new Date(patch.end) - +new Date(patch.start);
          const s = new Date(+new Date(series.start) + shift);
          patch.start = s.toISOString();
          patch.end = new Date(+s + length).toISOString();
        } else {
          delete patch.start;
          delete patch.end;
        }
      }
    } else if (instance) {
      // A single event in a series can't have its own repeat rule.
      delete patch.recurrence;
    }
    const notify = !!(patch.guests?.length || hadGuests);
    let event = await updateEvent(u, calendarId, targetId, patch, !!hasMeet, notify);
    if (moveTo && moveTo !== calendarId) {
      await moveEvent(u, calendarId, targetId, moveTo);
      event = { ...event, calendarId: moveTo };
    }
    return NextResponse.json({ event });
  } catch (e) {
    return NextResponse.json({ error: errorText(e) }, { status: 502 });
  }
}

/** DELETE ?calendarId&eventId[&scope=all][&notify=1] */
export async function DELETE(req: NextRequest) {
  const { u, error } = await me();
  if (error) return error;
  const p = req.nextUrl.searchParams;
  const calendarId = p.get("calendarId");
  const eventId = p.get("eventId");
  if (!calendarId || !eventId) return NextResponse.json({ error: "Missing event" }, { status: 400 });
  try {
    let id = eventId;
    if (p.get("scope") === "all") id = (await getEvent(u, calendarId, eventId)).recurringEventId ?? eventId;
    await deleteEvent(u, calendarId, id, p.get("notify") === "1");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: errorText(e) }, { status: 502 });
  }
}

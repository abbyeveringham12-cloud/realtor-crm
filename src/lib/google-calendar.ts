import type { User } from "@/db/schema";
import { accessToken } from "@/lib/gmail";

type GUser = Pick<User, "id" | "gmailRefreshToken">;
export type Interval = { start: number; end: number };

const API = "https://www.googleapis.com/calendar/v3";

function calendarError(status: number, message?: string) {
  if (status === 403 || status === 401) {
    return new Error("The CRM doesn't have permission to use your Google Calendar yet. Click Reconnect in Settings and allow Calendar.");
  }
  return new Error(`Google Calendar error: ${message ?? status}`);
}

/** Busy times on the calendar between two instants (epoch ms). */
export async function busyTimes(user: GUser, calendarId: string, from: Date, to: Date): Promise<Interval[]> {
  const token = await accessToken(user);
  const res = await fetch(`${API}/freeBusy`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: calendarId }] }),
    cache: "no-store",
  });
  const json = (await res.json()) as {
    calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: { reason?: string }[] }>;
    error?: { message?: string };
  };
  if (!res.ok) throw calendarError(res.status, json.error?.message);
  const cal = json.calendars?.[calendarId];
  if (cal?.errors?.length) throw new Error(`Google Calendar error: ${cal.errors[0]?.reason ?? "unknown"}`);
  return (cal?.busy ?? []).map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
}

export type NewEvent = {
  summary: string;
  description: string;
  start: Date;
  end: Date;
  timeZone: string;
  attendees: { email: string; displayName?: string }[];
  requestId: string;
};

/**
 * Create an event with a Google Meet link. Google emails the invitation to the attendees
 * (sendUpdates=all), so the guest gets the usual "Accept / Decline" invite.
 */
export async function createMeetEvent(user: GUser, calendarId: string, e: NewEvent) {
  const token = await accessToken(user);
  const url = `${API}/calendars/${encodeURIComponent(calendarId)}/events?conferenceDataVersion=1&sendUpdates=all`;
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      summary: e.summary,
      description: e.description,
      start: { dateTime: e.start.toISOString(), timeZone: e.timeZone },
      end: { dateTime: e.end.toISOString(), timeZone: e.timeZone },
      attendees: e.attendees,
      conferenceData: { createRequest: { requestId: e.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } },
      reminders: { useDefault: true },
    }),
  });
  const json = (await res.json()) as {
    id?: string;
    htmlLink?: string;
    hangoutLink?: string;
    conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
    error?: { message?: string };
  };
  if (!res.ok || !json.id) throw calendarError(res.status, json.error?.message);
  const meetLink = json.hangoutLink ?? json.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? null;
  return { id: json.id, htmlLink: json.htmlLink ?? null, meetLink };
}

/**
 * Whether a calendar event is still on: "gone" when it was deleted or cancelled in Google Calendar,
 * "live" when it's still there, or "unknown" when Google couldn't be asked (so callers can fall back).
 */
export async function eventStatus(user: GUser, calendarId: string, eventId: string): Promise<"live" | "gone" | "unknown"> {
  try {
    const token = await accessToken(user);
    const res = await fetch(`${API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?fields=status`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.status === 404 || res.status === 410) return "gone";
    if (!res.ok) return "unknown";
    const json = (await res.json()) as { status?: string };
    return json.status === "cancelled" ? "gone" : "live";
  } catch {
    return "unknown";
  }
}

// ---------------------------------------------------------------------------
// Dashboard calendar: list calendars and events, and add / change / delete events.
// ---------------------------------------------------------------------------

export type GCalendar = { id: string; name: string; color: string; accessRole: string; primary: boolean; selected: boolean };

/** Calendars in the user's Google calendar list (needs the calendarlist scope). */
export async function listCalendars(user: GUser): Promise<GCalendar[]> {
  const token = await accessToken(user);
  const res = await fetch(`${API}/users/me/calendarList?minAccessRole=freeBusyReader&maxResults=250`, {
    headers: { authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  const json = (await res.json()) as {
    items?: { id: string; summary?: string; summaryOverride?: string; backgroundColor?: string; accessRole?: string; primary?: boolean; hidden?: boolean; selected?: boolean }[];
    error?: { message?: string };
  };
  if (!res.ok) throw calendarError(res.status, json.error?.message);
  return (json.items ?? [])
    .filter((c) => !c.hidden)
    .map((c) => ({
      id: c.id,
      name: c.summaryOverride ?? c.summary ?? c.id,
      color: c.backgroundColor ?? "#039be5",
      accessRole: c.accessRole ?? "reader",
      primary: !!c.primary,
      selected: !!c.selected,
    }));
}

export type CalAttendee = { email: string; name: string | null; response: string; organizer: boolean; self: boolean; optional: boolean };

export type CalEvent = {
  id: string;
  calendarId: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  description: string | null;
  meetLink: string | null;
  htmlLink: string | null;
  attendees: CalAttendee[];
  colorId: string | null;
  recurringEventId: string | null;
  recurrence: string[] | null;
  /** Only busy/free is shared with the user: no title, no details, can't be opened. */
  busyOnly: boolean;
  organizer: string | null;
  transparency: "opaque" | "transparent";
  visibility: string;
};

type RawEvent = {
  id: string;
  status?: string;
  summary?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  location?: string;
  description?: string;
  hangoutLink?: string;
  htmlLink?: string;
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  attendees?: { email?: string; displayName?: string; responseStatus?: string; organizer?: boolean; self?: boolean; optional?: boolean; resource?: boolean }[];
  colorId?: string;
  recurringEventId?: string;
  recurrence?: string[];
  organizer?: { email?: string; displayName?: string };
  transparency?: string;
  visibility?: string;
};

function toCalEvent(calendarId: string, e: RawEvent): CalEvent {
  const allDay = !e.start?.dateTime;
  return {
    id: e.id,
    calendarId,
    title: e.summary ?? "(No title)",
    start: e.start?.dateTime ?? e.start?.date ?? "",
    end: e.end?.dateTime ?? e.end?.date ?? "",
    allDay,
    location: e.location ?? null,
    description: e.description ?? null,
    meetLink: e.hangoutLink ?? e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? null,
    htmlLink: e.htmlLink ?? null,
    attendees: (e.attendees ?? [])
      .filter((a) => a.email && !a.resource)
      .map((a) => ({
        email: a.email!,
        name: a.displayName ?? null,
        response: a.responseStatus ?? "needsAction",
        organizer: !!a.organizer,
        self: !!a.self,
        optional: !!a.optional,
      })),
    colorId: e.colorId ?? null,
    recurringEventId: e.recurringEventId ?? null,
    recurrence: e.recurrence ?? null,
    busyOnly: false,
    organizer: e.organizer?.displayName ?? e.organizer?.email ?? null,
    transparency: e.transparency === "transparent" ? "transparent" : "opaque",
    visibility: e.visibility ?? "default",
  };
}

/**
 * Events on one calendar between two instants, with repeating events expanded. When the user can only
 * see free/busy on that calendar (a teammate who hasn't shared details), the busy times come back as
 * "Busy" blocks instead.
 */
export async function listEvents(user: GUser, calendarId: string, from: Date, to: Date): Promise<{ events: CalEvent[]; busyOnly: boolean }> {
  const token = await accessToken(user);
  const events: CalEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "2500",
      ...(pageToken ? { pageToken } : {}),
    });
    const res = await fetch(`${API}/calendars/${encodeURIComponent(calendarId)}/events?${q}`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if ((res.status === 403 || res.status === 404) && page === 0) {
      // No access to event details: fall back to free/busy (works across a Google Workspace domain).
      try {
        const busy = await busyTimes(user, calendarId, from, to);
        return {
          busyOnly: true,
          events: busy.map((b, i) => ({
            ...toCalEvent(calendarId, { id: `busy-${b.start}-${i}`, summary: "Busy", start: { dateTime: new Date(b.start).toISOString() }, end: { dateTime: new Date(b.end).toISOString() } }),
            busyOnly: true,
          })),
        };
      } catch {
        throw new Error("No access to this calendar. Ask its owner to share it with you in Google Calendar.");
      }
    }
    const json = (await res.json()) as { items?: RawEvent[]; nextPageToken?: string; error?: { message?: string } };
    if (!res.ok) throw calendarError(res.status, json.error?.message);
    for (const e of json.items ?? []) if (e.status !== "cancelled") events.push(toCalEvent(calendarId, e));
    pageToken = json.nextPageToken;
    if (!pageToken) break;
  }
  return { events, busyOnly: false };
}

export type EventInput = {
  title?: string;
  start?: string;
  end?: string;
  allDay?: boolean;
  timeZone?: string;
  location?: string;
  description?: string;
  guests?: string[];
  /** true = add a Google Meet link, false = remove it, undefined = leave as is. */
  meet?: boolean;
  colorId?: string | null;
  /** RRULE lines, e.g. ["RRULE:FREQ=WEEKLY"]; [] = doesn't repeat. Only used on new events or a whole series. */
  recurrence?: string[];
  transparency?: "opaque" | "transparent";
  visibility?: string;
};

/** Turn the CRM's event fields into a Google event body. Dates for all-day events are YYYY-MM-DD; the end is the day after. */
function eventBody(e: EventInput, existingHasMeet = false) {
  const body: Record<string, unknown> = {};
  if (e.title !== undefined) body.summary = e.title;
  if (e.location !== undefined) body.location = e.location;
  if (e.description !== undefined) body.description = e.description;
  if (e.start !== undefined && e.end !== undefined) {
    if (e.allDay) {
      body.start = { date: e.start.slice(0, 10), dateTime: null };
      body.end = { date: e.end.slice(0, 10), dateTime: null };
    } else {
      body.start = { dateTime: new Date(e.start).toISOString(), timeZone: e.timeZone, date: null };
      body.end = { dateTime: new Date(e.end).toISOString(), timeZone: e.timeZone, date: null };
    }
  }
  if (e.guests !== undefined) body.attendees = e.guests.map((email) => ({ email }));
  if (e.meet === true && !existingHasMeet) {
    body.conferenceData = { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } };
  }
  if (e.meet === false && existingHasMeet) body.conferenceData = null;
  if (e.colorId !== undefined) body.colorId = e.colorId;
  if (e.recurrence !== undefined) body.recurrence = e.recurrence;
  if (e.transparency !== undefined) body.transparency = e.transparency;
  if (e.visibility !== undefined) body.visibility = e.visibility;
  return body;
}

async function calFetch(user: GUser, path: string, init: RequestInit) {
  const token = await accessToken(user);
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    cache: "no-store",
  });
  if (res.status === 204) return null;
  const json = (await res.json().catch(() => ({}))) as RawEvent & { error?: { message?: string } };
  if (!res.ok) throw calendarError(res.status, json.error?.message);
  return json;
}

const updatesFor = (guests?: string[]) => (guests && guests.length ? "all" : "none");

/** Add an event. Guests get Google's invitation email. */
export async function createEvent(user: GUser, calendarId: string, e: EventInput): Promise<CalEvent> {
  const q = `conferenceDataVersion=1&sendUpdates=${updatesFor(e.guests)}`;
  // A new event has nothing to clear, so leave out the nulls used to switch between all-day and timed.
  const body = JSON.stringify(eventBody(e), (_k, v) => (v === null ? undefined : v));
  const json = await calFetch(user, `/calendars/${encodeURIComponent(calendarId)}/events?${q}`, { method: "POST", body });
  return toCalEvent(calendarId, json!);
}

/** Read one event (used before changing a whole repeating series). */
export async function getEvent(user: GUser, calendarId: string, eventId: string): Promise<CalEvent> {
  const json = await calFetch(user, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, { method: "GET" });
  return toCalEvent(calendarId, json!);
}

/** Change an event. Guests are told about the change when there are any. */
export async function updateEvent(user: GUser, calendarId: string, eventId: string, e: EventInput, hasMeet: boolean, notifyGuests: boolean): Promise<CalEvent> {
  const q = `conferenceDataVersion=1&sendUpdates=${notifyGuests ? "all" : "none"}`;
  const json = await calFetch(user, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?${q}`, {
    method: "PATCH",
    body: JSON.stringify(eventBody(e, hasMeet)),
  });
  return toCalEvent(calendarId, json!);
}

/** Move an event to another of the user's calendars. */
export async function moveEvent(user: GUser, calendarId: string, eventId: string, destination: string) {
  await calFetch(user, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}/move?destination=${encodeURIComponent(destination)}`, { method: "POST" });
}

/** Delete an event (or a whole repeating series when given the series id). Guests get a cancellation. */
export async function deleteEvent(user: GUser, calendarId: string, eventId: string, notifyGuests: boolean) {
  await calFetch(user, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=${notifyGuests ? "all" : "none"}`, {
    method: "DELETE",
  });
}

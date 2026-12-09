"use client";

import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import { COMMON_TIME_ZONES, effectiveZone } from "@/lib/booking-settings";

type Props = {
  slug: string;
  title: string;
  description: string;
  durationMin: number;
  hostName: string;
  photoUrl: string | null;
  hostTimeZone: string;
  /** The host paused this link: show a short note instead of the calendar. */
  paused?: boolean;
};

const dayKey = (iso: string, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: effectiveZone(tz), year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const timeLabel = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: effectiveZone(tz), hour: "numeric", minute: "2-digit" }).format(new Date(iso)).toLowerCase();
const longDate = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
const DOW = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

export function BookingWidget(p: Props) {
  const [tz, setTz] = useState(p.hostTimeZone);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [month, setMonth] = useState<{ y: number; m: number } | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [step, setStep] = useState<"time" | "info" | "done">("time");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [booked, setBooked] = useState<{ start: string; meetLink: string | null } | null>(null);

  // Show times in the visitor's own zone by default.
  useEffect(() => {
    try {
      const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (own) setTz(own);
    } catch {}
  }, []);

  const load = () => {
    if (p.paused) return;
    setLoadError(null);
    setSlots(null);
    fetch(`/api/book/${encodeURIComponent(p.slug)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = (await r.json()) as { slots?: string[]; error?: string };
        if (!r.ok || !j.slots) throw new Error(j.error ?? "Couldn't load open times.");
        setSlots(j.slots);
      })
      .catch((e: Error) => setLoadError(e.message));
  };
  useEffect(load, [p.slug]);

  const byDay = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of slots ?? []) {
      const k = dayKey(s, tz);
      map.set(k, [...(map.get(k) ?? []), s]);
    }
    return map;
  }, [slots, tz]);

  // Pick the first open day once times load (or the zone changes).
  useEffect(() => {
    if (!slots) return;
    const first = [...byDay.keys()][0] ?? null;
    if (!day || !byDay.has(day)) setDay(first);
    if (!month && first) setMonth({ y: Number(first.slice(0, 4)), m: Number(first.slice(5, 7)) });
  }, [byDay, slots]); // eslint-disable-line react-hooks/exhaustive-deps

  // A time offered in an email ("Offer times you're free") links here with ?t=<start>: jump straight to it.
  useEffect(() => {
    if (!slots) return;
    const want = new URLSearchParams(window.location.search).get("t");
    if (!want) return;
    const hit = slots.find((s) => new Date(s).getTime() === new Date(want).getTime());
    if (!hit) return;
    const k = dayKey(hit, tz);
    setDay(k);
    setMonth({ y: Number(k.slice(0, 4)), m: Number(k.slice(5, 7)) });
    setSlot(hit);
    setStep("info");
  }, [slots]); // eslint-disable-line react-hooks/exhaustive-deps

  const zones = useMemo(() => {
    const list = [...COMMON_TIME_ZONES];
    if (!list.some((z) => z.id === tz)) list.unshift({ id: tz, label: tz.replace(/_/g, " ") });
    return list;
  }, [tz]);

  async function submit(form: HTMLFormElement) {
    if (!slot) return;
    setSubmitting(true);
    setFormError(null);
    const fd = new FormData(form);
    const body = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
    try {
      const r = await fetch(`/api/book/${encodeURIComponent(p.slug)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, start: slot, timeZone: tz }),
      });
      const j = (await r.json()) as { ok?: boolean; error?: string; taken?: boolean; meetLink?: string | null };
      if (!r.ok || !j.ok) {
        setFormError(j.error ?? "Something went wrong. Please try again.");
        if (j.taken) {
          setSlot(null);
          setStep("time");
          load();
        }
        return;
      }
      setBooked({ start: slot, meetLink: j.meetLink ?? null });
      setStep("done");
    } catch {
      setFormError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const header = (
    <div className="flex flex-col items-center text-center">
      {p.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.photoUrl} alt={p.hostName} className="size-20 rounded-full border-4 border-brand-pink object-cover" referrerPolicy="no-referrer" />
      ) : (
        <div className="flex size-20 items-center justify-center rounded-full bg-white/20 text-3xl font-semibold">{p.hostName.charAt(0)}</div>
      )}
      <h1 className="mt-4 text-2xl font-semibold leading-tight">{p.title}</h1>
      <p className="mt-1 text-sm text-white/75">with {p.hostName} · {p.durationMin} min · Google Meet</p>
    </div>
  );

  if (p.paused) {
    return (
      <Shell step={1}>
        <div className="card mx-auto max-w-xl p-8 text-center">
          <h1 className="text-xl font-semibold">Bookings are paused</h1>
          <p className="mt-2 text-slate-600">{p.hostName} isn&apos;t taking new bookings on this page right now. Please check back soon.</p>
        </div>
      </Shell>
    );
  }

  if (step === "done" && booked) {
    return (
      <Shell step={3}>
        <div className="card mx-auto max-w-xl p-8 text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-brand-50 text-2xl text-brand-700">✓</div>
          <h1 className="mt-4 text-xl font-semibold">You&apos;re booked</h1>
          <p className="mt-2 text-slate-600">
            {p.title} with {p.hostName}
            <br />
            <b>{longDate(dayKey(booked.start, tz))}, {timeLabel(booked.start, tz)}</b>
          </p>
          {booked.meetLink && (
            <p className="mt-3 text-sm">
              Google Meet: <a className="text-brand-700 underline" href={booked.meetLink}>{booked.meetLink}</a>
            </p>
          )}
          <p className="mt-4 text-sm text-slate-500">A confirmation email and a calendar invite are on their way to you.</p>
        </div>
      </Shell>
    );
  }

  if (step === "info" && slot) {
    return (
      <Shell step={2}>
        <form
          className="card mx-auto max-w-3xl overflow-hidden"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <div className="space-y-5 p-6 sm:p-8">
            <p className="font-semibold text-slate-800">
              {longDate(dayKey(slot, tz))} {timeLabel(slot, tz)}{" "}
              <button type="button" className="text-sm font-semibold text-brand-700 hover:underline" onClick={() => setStep("time")}>Edit</button>
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" name="firstName" required autoComplete="given-name" />
              <Field label="Last name" name="lastName" required autoComplete="family-name" />
            </div>
            <Field label="Your email address" name="email" type="email" required autoComplete="email" />
            <Field label="Mobile phone number" name="phone" type="tel" required autoComplete="tel" />
            <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
              <Field label="Address (optional)" name="address" autoComplete="street-address" />
              <Field label="City (optional)" name="city" autoComplete="address-level2" />
            </div>
            <Field label="Please share anything that will help prepare for our meeting." name="notes" textarea />
            {/* Honeypot for bots */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
            {formError && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{formError}</p>}
          </div>
          <div className="flex items-center justify-between bg-slate-50 px-6 py-4 sm:px-8">
            <button type="button" className="btn-secondary px-5 py-2" onClick={() => setStep("time")}>‹ Back</button>
            <button className="btn-primary px-6 py-2" disabled={submitting}>{submitting ? "Booking…" : "Confirm"}</button>
          </div>
        </form>
      </Shell>
    );
  }

  // Month grid
  const cur = month ?? (() => {
    const k = dayKey(new Date().toISOString(), tz);
    return { y: Number(k.slice(0, 4)), m: Number(k.slice(5, 7)) };
  })();
  const firstDow = new Date(Date.UTC(cur.y, cur.m - 1, 1)).getUTCDay();
  const daysIn = new Date(Date.UTC(cur.y, cur.m, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(firstDow).fill(null), ...Array.from({ length: daysIn }, (_, i) => `${cur.y}-${String(cur.m).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`)];
  const keys = [...byDay.keys()];
  const monthKey = `${cur.y}-${String(cur.m).padStart(2, "0")}`;
  const canPrev = keys.some((k) => k.slice(0, 7) < monthKey);
  const canNext = keys.some((k) => k.slice(0, 7) > monthKey);
  const shift = (d: number) => {
    const dt = new Date(Date.UTC(cur.y, cur.m - 1 + d, 1));
    setMonth({ y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1 });
  };

  return (
    <Shell step={1}>
      <div className="card mx-auto grid max-w-4xl overflow-hidden md:grid-cols-2">
        <div className="bg-brand-600 px-6 py-8 text-white">
          {header}
          {p.description && <p className="mt-3 text-center text-sm text-white/80">{p.description}</p>}
          <div className="mt-6 flex items-center justify-center gap-4">
            <button type="button" aria-label="Previous month" disabled={!canPrev} onClick={() => shift(-1)} className="px-2 text-xl disabled:opacity-30">‹</button>
            <span className="text-lg font-semibold">{new Date(Date.UTC(cur.y, cur.m - 1, 1)).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" })}</span>
            <button type="button" aria-label="Next month" disabled={!canNext} onClick={() => shift(1)} className="px-2 text-xl disabled:opacity-30">›</button>
          </div>
          <div className="mt-4 grid grid-cols-7 gap-y-2 text-center text-sm">
            {DOW.map((d) => (
              <div key={d} className="text-xs font-semibold">{d}</div>
            ))}
            {cells.map((k, i) => {
              if (!k) return <div key={`e${i}`} />;
              const open = byDay.has(k);
              return (
                <div key={k} className="flex justify-center">
                  <button
                    type="button"
                    disabled={!open}
                    onClick={() => setDay(k)}
                    className={clsx(
                      "size-9 rounded-full",
                      k === day ? "bg-white font-semibold text-brand-600" : open ? "font-semibold hover:bg-white/20" : "text-white/35",
                    )}
                  >
                    {Number(k.slice(8))}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-6">
          <p className="font-semibold">Meeting duration</p>
          <div className="mt-2 rounded bg-brand-100 py-2 text-center text-sm font-medium text-brand-navy">{p.durationMin} mins</div>
          <p className="mt-5 font-semibold">What time works best?</p>
          {day && <p className="text-sm text-slate-600">Showing times for <b>{longDate(day)}</b></p>}
          <select value={tz} onChange={(e) => setTz(e.target.value)} className="mt-2 w-full bg-transparent py-1 text-sm font-semibold text-brand-700 outline-none" aria-label="Time zone">
            {zones.map((z) => (
              <option key={z.id} value={z.id}>{z.label}</option>
            ))}
          </select>
          <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1 scrollbar-visible">
            {loadError ? (
              <div className="space-y-2 text-sm text-red-700">
                <p>{loadError}</p>
                <button type="button" onClick={load} className="btn-secondary">Try again</button>
              </div>
            ) : !slots ? (
              <p className="text-sm text-slate-500">Loading open times…</p>
            ) : !day ? (
              <p className="text-sm text-slate-500">No open times right now. Please check back soon.</p>
            ) : (
              (byDay.get(day) ?? []).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSlot(s);
                    setFormError(null);
                    setStep("info");
                  }}
                  className="w-full rounded border border-slate-300 py-3 text-center hover:border-brand-500 hover:bg-brand-50"
                >
                  {timeLabel(s, tz)}
                </button>
              ))
            )}
          </div>
          {formError && <p className="mt-3 rounded bg-red-50 p-2 text-sm text-red-700">{formError}</p>}
        </div>
      </div>
    </Shell>
  );
}

function Shell({ step, children }: { step: 1 | 2 | 3; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#f2f7fa] px-4 py-8">
      <div className="mx-auto mb-6 flex max-w-sm items-start justify-between text-xs tracking-wide text-slate-600">
        {["CHOOSE TIME", "YOUR INFO"].map((label, i) => (
          <div key={label} className="flex w-24 flex-col items-center gap-2">
            <span className={clsx("size-6 rounded-full border-2", i + 1 <= step ? "border-brand-pink" : "border-slate-300", i + 1 < step && "bg-brand-pink")} />
            {label}
          </div>
        ))}
      </div>
      {children}
    </div>
  );
}

const FIELD_CLS = "w-full rounded border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

function Field(props: { label: string; name: string; required?: boolean; textarea?: boolean; type?: string; autoComplete?: string }) {
  const id = `f-${props.name}`;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-slate-700">
        {props.label}
        {props.required && " *"}
      </label>
      {props.textarea ? (
        <textarea id={id} name={props.name} required={props.required} rows={3} maxLength={4000} className={FIELD_CLS} />
      ) : (
        <input id={id} name={props.name} type={props.type ?? "text"} required={props.required} autoComplete={props.autoComplete} maxLength={200} className={FIELD_CLS} />
      )}
    </div>
  );
}

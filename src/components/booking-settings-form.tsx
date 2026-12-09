"use client";

import { useState, useTransition } from "react";
import { saveBookingSettings } from "@/lib/actions";
import { squarePhoto } from "@/lib/square-photo";
import { type BookingSettings, bookingPhotoUrl, COMMON_TIME_ZONES, WEEKDAYS } from "@/lib/booking-settings";

export function BookingSettingsForm({ settings, index = 0 }: { settings: BookingSettings; index?: number }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [days, setDays] = useState(() => settings.hours.map((w) => w.length > 0));
  // "" = keep the saved photo, "remove" = use the Google photo again, data: URL = new upload.
  const [photo, setPhoto] = useState("");
  const preview = photo.startsWith("data:") ? photo : photo === "remove" ? settings.photoUrl ?? null : bookingPhotoUrl(settings);
  const zones = COMMON_TIME_ZONES.some((z) => z.id === settings.timeZone)
    ? COMMON_TIME_ZONES
    : [{ id: settings.timeZone, label: settings.timeZone }, ...COMMON_TIME_ZONES];

  return (
    <form
      className="space-y-4"
      action={(fd) =>
        start(async () => {
          const r = await saveBookingSettings(fd);
          setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
        })
      }
    >
      <input type="hidden" name="link" value={index} />
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="enabled" defaultChecked={settings.enabled} className="size-4 accent-brand-600" />
        Booking page is on (anyone with the link can book)
      </label>

      {index > 0 ? (
        <p className="text-sm text-slate-500">Uses the same photo as your first booking link.</p>
      ) : (
        <div className="flex items-center gap-4">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="size-16 rounded-full object-cover" referrerPolicy="no-referrer" />
          ) : (
            <div className="flex size-16 items-center justify-center rounded-full bg-slate-200 text-xl text-slate-500">?</div>
          )}
          <div className="space-y-1 text-sm">
            <p className="label">Photo on the booking page and emails</p>
            <div className="flex items-center gap-3">
              <label className="btn-secondary cursor-pointer">
                Upload photo
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setPhoto(await squarePhoto(f));
                  }}
                />
              </label>
              {(settings.photoData || photo.startsWith("data:")) && (
                <button type="button" className="text-slate-500 hover:underline" onClick={() => setPhoto("remove")}>Remove</button>
              )}
            </div>
          </div>
          <input type="hidden" name="photoData" value={photo} />
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="bk-title">Meeting name</label>
          <input id="bk-title" name="title" className="input" defaultValue={settings.title} />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="bk-desc">Short description (shown under the name)</label>
          <textarea id="bk-desc" name="description" className="input" rows={2} defaultValue={settings.description} />
        </div>
        <div>
          <label className="label" htmlFor="bk-slug">Link name</label>
          <div className="flex items-center gap-1 text-sm text-slate-500">
            <span>/book/</span>
            <input id="bk-slug" name="slug" className="input" defaultValue={settings.slug} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="bk-tz">Time zone for your hours</label>
          <select id="bk-tz" name="timeZone" className="input" defaultValue={settings.timeZone}>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>{z.label}</option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <p className="label">Hours people can book</p>
        <div className="space-y-1.5">
          {WEEKDAYS.map((d, i) => {
            const w = settings.hours[i]?.[0];
            return (
              <div key={d} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <label className="flex w-full items-center gap-2 sm:w-32">
                  <input
                    type="checkbox"
                    name={`day${i}`}
                    checked={days[i]}
                    onChange={(e) => setDays((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))}
                    className="size-4 accent-brand-600"
                  />
                  {d}
                </label>
                {days[i] ? (
                  <>
                    <input type="time" name={`start${i}`} defaultValue={w?.start ?? "09:00"} step={900} className="input w-32" />
                    <span className="text-slate-400">to</span>
                    <input type="time" name={`end${i}`} defaultValue={w?.end ?? "17:00"} step={900} className="input w-32" />
                  </>
                ) : (
                  <span className="text-slate-400">Unavailable</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Num name="durationMin" label="Meeting length (minutes)" value={settings.durationMin} />
        <Num name="incrementMin" label="Start times every (minutes)" value={settings.incrementMin} />
        <Num name="bufferMin" label="Gap before and after other events (minutes)" value={settings.bufferMin} />
        <Num name="noticeHours" label="Minimum notice (hours)" value={settings.noticeHours} />
        <Num name="horizonDays" label="How far ahead people can book (days)" value={settings.horizonDays} />
      </div>
      <p className="text-xs text-slate-500">Anything already on your Google Calendar blocks that time automatically.</p>

      <div>
        <p className="label">Reminder emails to the guest (sent from your Gmail)</p>
        <div className="space-y-1.5">
          {[0, 1, 2].map((i) => {
            const m = settings.reminders[i];
            const unit = m && m % 1440 === 0 ? 1440 : m && m % 60 === 0 ? 60 : 1;
            return (
              <div key={i} className="flex items-center gap-2 text-sm">
                <input type="number" min={0} name={`reminder${i}`} defaultValue={m ? m / unit : ""} placeholder="—" className="input w-20" />
                <select name={`reminderUnit${i}`} defaultValue={String(m ? unit : 60)} className="input w-40">
                  <option value="1">minutes before</option>
                  <option value="60">hours before</option>
                  <option value="1440">days before</option>
                </select>
              </div>
            );
          })}
        </div>
        <p className="mt-1 text-xs text-slate-500">Leave a row blank to skip it. A confirmation email goes out right after someone books.</p>
      </div>

      <div>
        <label className="label" htmlFor="bk-blocked">Blocked emails</label>
        <textarea
          id="bk-blocked"
          name="blockedEmails"
          className="input font-mono text-sm"
          rows={3}
          defaultValue={(settings.blockedEmails ?? []).join("\n")}
          placeholder={"spammer@example.com\n@baddomain.com"}
        />
        <p className="mt-1 text-xs text-slate-500">
          One per line. These people can&apos;t book on any of your booking links. Start with @ (like @baddomain.com) to block a whole domain.
        </p>
      </div>

      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save booking settings"}</button>
        {msg && <span className={msg.ok ? "text-sm text-brand-700" : "text-sm text-red-600"}>{msg.text}</span>}
      </div>
    </form>
  );
}

function Num({ name, label, value }: { name: string; label: string; value: number }) {
  return (
    <div>
      <label className="label" htmlFor={`bk-${name}`}>{label}</label>
      <input id={`bk-${name}`} type="number" name={name} min={0} defaultValue={value} className="input" />
    </div>
  );
}

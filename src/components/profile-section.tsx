"use client";

import { APP_TIME_ZONE } from "@/lib/format";
import { useRef, useState, useTransition } from "react";
import { changePassword, removePassword, saveProfile } from "@/lib/profile-actions";
import { COMMON_TIME_ZONES } from "@/lib/booking-settings";
import { squarePhoto } from "@/lib/square-photo";
import { RequestResetForm } from "@/components/reset-forms";

type Msg = { ok: boolean; text: string } | null;
type R = { ok: true; message?: string } | { ok: false; error: string };

function Note({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return <p className={`rounded p-2 text-sm ${msg.ok ? "bg-brand-50 text-brand-700" : "bg-red-50 text-red-700"}`}>{msg.text}</p>;
}

export type Profile = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  timeZone: string | null;
  photoUrl: string | null;
  hasPassword: boolean;
};

/** Settings > Profile: details, photo and sign-in options. */
export function ProfileSection({ profile }: { profile: Profile }) {
  const [photo, setPhoto] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const preview = photo.startsWith("data:") ? photo : photo === "remove" ? null : profile.photoUrl;
  const zone = profile.timeZone ?? APP_TIME_ZONE;
  const zones = COMMON_TIME_ZONES.some((z) => z.id === zone) ? COMMON_TIME_ZONES : [{ id: zone, label: zone }, ...COMMON_TIME_ZONES];
  const initials = profile.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <div className="space-y-4">
      <section className="card space-y-4 p-5">
        <h2 className="font-semibold">Your details</h2>
        <form
          className="space-y-4"
          action={(form) =>
            start(async () => {
              const r = await saveProfile(form);
              setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
              if (r.ok) setPhoto("");
            })
          }
        >
          <div className="flex items-center gap-4">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="" className="size-20 shrink-0 rounded-full object-cover" />
            ) : (
              <span className="flex size-20 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xl font-semibold text-brand-700">{initials}</span>
            )}
            <div className="space-y-1 text-sm">
              <p className="label">Profile photo</p>
              <label className="btn-secondary cursor-pointer">
                Upload photo
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setPhoto(await squarePhoto(f));
                  }}
                />
              </label>
              {preview && (
                <button type="button" className="ml-3 text-slate-500 hover:underline" onClick={() => setPhoto("remove")}>
                  Remove
                </button>
              )}
            </div>
          </div>
          <input type="hidden" name="photoData" value={photo} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="pf-name">Name</label>
              <input id="pf-name" name="name" defaultValue={profile.name !== profile.email ? profile.name : ""} required className="input" />
            </div>
            <div>
              <label className="label" htmlFor="pf-email">Email</label>
              <input id="pf-email" value={profile.email} readOnly className="input bg-slate-50 text-slate-500" />
              <p className="mt-1 text-xs text-slate-500">The address you sign in with, by Google or password.</p>
            </div>
            <div>
              <label className="label" htmlFor="pf-phone">Phone number</label>
              <input id="pf-phone" name="phone" type="tel" autoComplete="tel" defaultValue={profile.phone ?? ""} placeholder="587-555-0123" className="input" />
            </div>
            <div>
              <label className="label" htmlFor="pf-tz">Time zone</label>
              <select id="pf-tz" name="timeZone" defaultValue={zone} className="input">
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>{z.label}</option>
                ))}
              </select>
            </div>
          </div>
          <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save profile"}</button>
          <Note msg={msg} />
        </form>
      </section>
      <SignInSection profile={profile} />
    </div>
  );
}

function SignInSection({ profile }: { profile: Profile }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const show = (r: R) => setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
  return (
    <section className="card space-y-4 p-5">
      <div>
        <h2 className="font-semibold">Sign-in and password</h2>
        <p className="text-sm text-slate-600">You can sign in either way. Both open the same account.</p>
      </div>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
        <li className="flex items-center justify-between gap-3 px-3 py-2">
          <span>
            <b>Google</b> <span className="text-slate-500">({profile.email})</span>
          </span>
          <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">On</span>
        </li>
        <li className="flex items-center justify-between gap-3 px-3 py-2">
          <span>
            <b>Email and password</b>
          </span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${profile.hasPassword ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-600"}`}>
            {profile.hasPassword ? "On" : "Not set up"}
          </span>
        </li>
      </ul>
      <form
        ref={formRef}
        className="space-y-3"
        action={(form) =>
          start(async () => {
            const r = await changePassword(form);
            show(r);
            if (r.ok) formRef.current?.reset();
          })
        }
      >
        <p className="text-sm font-medium">{profile.hasPassword ? "Change your password" : "Set a password"}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {profile.hasPassword && (
            <div>
              <label className="label" htmlFor="pw-current">Current password</label>
              <input id="pw-current" name="current" type="password" autoComplete="current-password" required className="input" />
            </div>
          )}
          <div>
            <label className="label" htmlFor="pw-new">New password</label>
            <input id="pw-new" name="password" type="password" autoComplete="new-password" minLength={8} required className="input" />
          </div>
          <div>
            <label className="label" htmlFor="pw-confirm">Type it again</label>
            <input id="pw-confirm" name="confirm" type="password" autoComplete="new-password" minLength={8} required className="input" />
          </div>
        </div>
        <p className="text-xs text-slate-500">At least 8 characters.</p>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary" disabled={pending}>{profile.hasPassword ? "Change password" : "Set password"}</button>
          {profile.hasPassword &&
            (confirmRemove ? (
              <span className="flex items-center gap-2 text-sm">
                Turn off password sign-in?
                <button type="button" className="btn-danger" onClick={() => start(async () => { show(await removePassword()); setConfirmRemove(false); })}>
                  Yes, remove
                </button>
                <button type="button" className="text-slate-500 hover:underline" onClick={() => setConfirmRemove(false)}>Cancel</button>
              </span>
            ) : (
              <button type="button" className="text-sm text-slate-500 hover:underline" onClick={() => setConfirmRemove(true)}>
                Remove password
              </button>
            ))}
        </div>
        <Note msg={msg} />
      </form>
      {profile.hasPassword && (
        <div className="space-y-2 border-t border-slate-200 pt-4">
          <p className="text-sm text-slate-600">Forgot your current password? We&apos;ll email a reset link to {profile.email}.</p>
          <RequestResetForm email={profile.email} compact />
        </div>
      )}
    </section>
  );
}

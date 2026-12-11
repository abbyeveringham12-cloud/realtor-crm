import type { Metadata } from "next";
import { brand } from "@brand";
import Link from "next/link";
import { redirect } from "next/navigation";
import { enabledBookingLinks } from "@/lib/booking";
import { bookingPhotoUrl } from "@/lib/booking-settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: `Book a meeting | ${brand.name}`, robots: { index: false } };

const PHONE = brand.phone;
const PHONE_HREF = `tel:${brand.phone.replace(/[^\d+]/g, "")}`;

/**
 * Short link used by the website popup and emails. Never a 404:
 * one open booking page -> go straight there; several -> let the visitor pick;
 * none open -> the paused page if there's just one, otherwise a friendly note.
 */
export default async function BookIndex() {
  const all = await enabledBookingLinks();
  const open = all.filter((l) => !l.settings.paused);

  if (open.length === 1) redirect(`/book/${open[0].settings.slug}`);
  if (open.length === 0 && all.length === 1) redirect(`/book/${all[0].settings.slug}`);

  return (
    <div className="min-h-screen bg-brand-50 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <div className="mb-8 flex flex-col items-center text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={brand.logo} alt="" className="mb-3 size-14" />
          <h1 className="text-2xl font-bold text-brand-navy">{open.length ? `Book a meeting with ${brand.name}` : "Bookings are paused"}</h1>
          <p className="mt-2 text-slate-600">
            {open.length
              ? "Pick the meeting that fits you best."
              : "We aren't taking new bookings online right now. Please call or text us and we'll find a time."}
          </p>
        </div>

        {open.length > 0 ? (
          <ul className="space-y-3">
            {open.map(({ user, settings: s }) => {
              const photo = bookingPhotoUrl(s);
              return (
                <li key={s.slug}>
                  <Link
                    href={`/book/${s.slug}`}
                    className="card flex items-center gap-4 p-5 transition hover:border-brand-600 hover:shadow-md"
                  >
                    {photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photo} alt="" className="size-14 shrink-0 rounded-full object-cover" />
                    ) : (
                      <div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xl font-semibold text-white">
                        {(user.name ?? "N").charAt(0)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-brand-navy">{s.title}</div>
                      <div className="mt-0.5 text-sm text-slate-600">
                        {s.durationMin} min{user.name ? ` · with ${user.name}` : ""}
                      </div>
                      {s.description && <div className="mt-1 line-clamp-2 text-sm text-slate-500">{s.description}</div>}
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-brand-600">Book →</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : PHONE ? (
          <div className="card p-6 text-center">
            <a href={PHONE_HREF} className="text-lg font-semibold text-brand-600">
              {PHONE}
            </a>
          </div>
        ) : null}
      </div>
    </div>
  );
}

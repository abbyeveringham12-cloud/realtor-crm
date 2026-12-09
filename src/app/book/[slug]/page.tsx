import { brand } from "@brand";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookingWidget } from "@/components/booking-widget";
import { bookingHost } from "@/lib/booking";
import { bookingPhotoUrl } from "@/lib/booking-settings";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const host = await bookingHost((await params).slug);
  return { title: host ? `${host.settings.title} | ${brand.name}` : `Book a meeting | ${brand.name}`, robots: { index: false } };
}

/** Public booking page. No sign-in; see /api/book/[slug] for what happens on submit. */
export default async function BookPage({ params }: Params) {
  const host = await bookingHost((await params).slug);
  if (!host) notFound();
  const s = host.settings;
  return (
    <BookingWidget
      slug={s.slug}
      title={s.title}
      description={s.description}
      durationMin={s.durationMin}
      hostName={host.user.name}
      photoUrl={bookingPhotoUrl(s)}
      hostTimeZone={s.timeZone}
      paused={!!s.paused}
    />
  );
}

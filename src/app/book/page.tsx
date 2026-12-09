import { notFound, redirect } from "next/navigation";
import { enabledBookingSlugs } from "@/lib/booking";

export const dynamic = "force-dynamic";

/** Short link: /book goes to the booking page when there's just one. */
export default async function BookIndex() {
  const slugs = await enabledBookingSlugs();
  if (slugs.length === 1) redirect(`/book/${slugs[0]}`);
  notFound();
}

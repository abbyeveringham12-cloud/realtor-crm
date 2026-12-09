"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addBookingLink, deleteBookingLink, setBookingPaused } from "@/lib/actions";

/** "Pause", "+ Add another link" and "Delete this link" on the Settings booking section. */
export function BookingLinkButtons({ index, canDelete, canAdd, paused }: { index: number; canDelete: boolean; canAdd: boolean; paused?: boolean | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="ml-auto flex flex-wrap items-center gap-3 text-sm">
      {error && <span className="text-red-600">{error}</span>}
      {paused != null && (
        <button
          type="button"
          disabled={pending}
          className={paused ? "rounded-full bg-brand-600 px-3 py-1 font-medium text-white hover:bg-brand-700" : "rounded-full border border-amber-300 bg-amber-50 px-3 py-1 font-medium text-amber-800 hover:bg-amber-100"}
          onClick={() =>
            start(async () => {
              const r = await setBookingPaused(index, !paused);
              if (r.ok) router.refresh();
              else setError(r.error);
            })
          }
        >
          {paused ? "▶ Resume bookings" : "❚❚ Pause bookings"}
        </button>
      )}
      {canDelete && (
        <button
          type="button"
          disabled={pending}
          className="text-slate-500 hover:text-red-600 hover:underline"
          onClick={() =>
            start(async () => {
              const r = await deleteBookingLink(index);
              if (r.ok) router.push("/settings?s=booking&link=0");
              else setError(r.error);
            })
          }
        >
          Delete this link
        </button>
      )}
      {canAdd ? (
        <button
          type="button"
          disabled={pending}
          className="font-medium text-brand-700 hover:underline"
          onClick={() =>
            start(async () => {
              const r = await addBookingLink();
              if (r.ok) router.push(`/settings?s=booking&link=${r.index}`);
              else setError(r.error);
            })
          }
        >
          + Add another link
        </button>
      ) : (
        <span className="text-slate-400">Save your first link to add more</span>
      )}
    </div>
  );
}

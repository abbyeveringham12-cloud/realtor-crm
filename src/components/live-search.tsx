"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

/**
 * A search box that filters the list as you type (no Enter needed). Keeps every other filter in the
 * URL, resets paging, and still works inside a form for Enter.
 */
export function LiveSearch({ defaultValue, placeholder, className }: { defaultValue: string; placeholder: string; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return (
    <input
      name="q"
      type="search"
      autoComplete="off"
      defaultValue={defaultValue}
      placeholder={placeholder}
      className={className}
      aria-busy={pending}
      onChange={(e) => {
        const q = e.target.value;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          const params = new URLSearchParams(window.location.search);
          if (q.trim()) params.set("q", q);
          else params.delete("q");
          params.delete("page");
          const qs = params.toString();
          start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
        }, 250);
      }}
    />
  );
}

"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

/**
 * Applies a filter form as soon as a value changes, so there's no Apply button. Dropdowns apply right
 * away; number boxes (revenue) apply after a short pause in typing. Fields can sit outside the form
 * and join it with form="<id>". The search box (name="q") handles itself (see LiveSearch).
 */
export function AutoFilter({ formId }: { formId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const apply = () => {
      const form = document.getElementById(formId) as HTMLFormElement | null;
      if (!form) return;
      const params = new URLSearchParams();
      for (const [k, v] of new FormData(form)) if (typeof v === "string" && v.trim()) params.set(k, v);
      // A search box outside the form keeps its own value in the URL.
      const q = new URLSearchParams(window.location.search).get("q");
      if (q && !form.elements.namedItem("q")) params.set("q", q);
      const qs = params.toString();
      const next = qs ? `${pathname}?${qs}` : pathname;
      if (next !== `${pathname}${window.location.search}`) start(() => router.replace(next, { scroll: false }));
    };
    const mine = (t: EventTarget | null): t is HTMLInputElement | HTMLSelectElement =>
      (t instanceof HTMLInputElement || t instanceof HTMLSelectElement) && t.form?.id === formId && t.name !== "q";
    const onChange = (e: Event) => {
      if (!mine(e.target)) return;
      if (timer.current) clearTimeout(timer.current);
      // A custom date range waits until both dates are picked.
      if (e.target instanceof HTMLSelectElement && e.target.value === "custom") return;
      apply();
    };
    const onInput = (e: Event) => {
      if (!mine(e.target) || e.target.type !== "number") return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(apply, 700);
    };
    const onSubmit = (e: Event) => {
      if ((e.target as HTMLElement).id !== formId) return;
      e.preventDefault();
      apply();
    };
    document.addEventListener("change", onChange);
    document.addEventListener("input", onInput);
    document.addEventListener("submit", onSubmit);
    return () => {
      document.removeEventListener("change", onChange);
      document.removeEventListener("input", onInput);
      document.removeEventListener("submit", onSubmit);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [formId, pathname, router]);
  return null;
}

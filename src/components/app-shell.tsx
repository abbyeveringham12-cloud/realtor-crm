"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * Installed-app helpers: registers the service worker (fast loads, offline screen) and, when the CRM is
 * opened from the home screen, adds pull-down-to-refresh, which iPhone home-screen apps don't have.
 */
export function AppShell() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const start = useRef<number | null>(null);
  const pullRef = useRef(0);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    if (!standalone) return;
    const scrolledInside = (el: EventTarget | null) => {
      for (let n = el as HTMLElement | null; n && n !== document.body; n = n.parentElement) {
        if (n.scrollTop > 0) return true;
        const pos = getComputedStyle(n).position;
        if (pos === "fixed") return true; // dialogs, panels and the menu scroll on their own
      }
      return false;
    };
    const onStart = (e: TouchEvent) => {
      start.current = window.scrollY <= 0 && e.touches.length === 1 && !scrolledInside(e.target) ? e.touches[0].clientY : null;
    };
    const onMove = (e: TouchEvent) => {
      if (start.current === null) return;
      const d = e.touches[0].clientY - start.current;
      pullRef.current = d > 0 ? Math.min(d * 0.5, 90) : 0;
      setPull(pullRef.current);
    };
    const onEnd = () => {
      if (start.current !== null && pullRef.current >= 70) {
        setRefreshing(true);
        router.refresh();
        setTimeout(() => setRefreshing(false), 900);
      }
      start.current = null;
      pullRef.current = 0;
      setPull(0);
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [router]);

  if (!pull && !refreshing) return null;
  const ready = pull >= 70 || refreshing;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center"
      style={{ top: `calc(env(safe-area-inset-top) + 3.75rem + ${refreshing ? 8 : pull * 0.4}px)` }}
      aria-hidden
    >
      <span className="flex size-9 items-center justify-center rounded-full bg-white shadow-md ring-1 ring-slate-200">
        <svg
          viewBox="0 0 20 20"
          className={refreshing ? "size-5 animate-spin text-brand-600" : "size-5 text-brand-600"}
          style={refreshing ? undefined : { transform: `rotate(${pull * 4}deg)`, opacity: ready ? 1 : 0.5 }}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M16 10a6 6 0 1 1-1.8-4.3M16 3v4h-4" />
        </svg>
      </span>
    </div>
  );
}

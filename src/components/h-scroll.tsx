"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";

/**
 * A sideways-scrolling area with its own scroll bar pinned to the bottom of the screen,
 * so wide tables can be scrolled with a mouse without first scrolling down to the table's end.
 */
export function HScroll({ children, className }: { children: React.ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);
  const [size, setSize] = useState({ scroll: 0, client: 0 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ scroll: el.scrollWidth, client: el.clientWidth });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    // Columns or rows added later (e.g. "Show closed stages") change the width without resizing the box.
    const mo = new MutationObserver(measure);
    mo.observe(el, { childList: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  const follow = (from: HTMLDivElement | null, to: HTMLDivElement | null) => {
    if (!from || !to) return;
    if (syncing.current) {
      syncing.current = false;
      return;
    }
    if (to.scrollLeft !== from.scrollLeft) {
      syncing.current = true;
      to.scrollLeft = from.scrollLeft;
    }
  };

  const overflowing = size.scroll > size.client + 1;
  return (
    <>
      <div ref={box} onScroll={() => follow(box.current, bar.current)} className={clsx("overflow-x-auto", overflowing && "no-native-scrollbar", className)}>
        {children}
      </div>
      {overflowing && (
        <div
          ref={bar}
          onScroll={() => follow(bar.current, box.current)}
          className="scrollbar-visible sticky bottom-0 z-20 overflow-x-scroll border-t border-slate-200 bg-white/95"
          aria-hidden
        >
          <div style={{ width: size.scroll, height: 1 }} />
        </div>
      )}
    </>
  );
}

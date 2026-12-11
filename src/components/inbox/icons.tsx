import clsx from "clsx";

/** Gmail-style toolbar icons (24px outlines). */
export const I = {
  archive: "M4 5h16v4H4zM5 9v10h14V9M10 13h4",
  inbox: "M4 4h16v16H4zM4 14h4l1.5 2h5L16 14h4",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  restore: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M12 17v-6M9.5 13.5L12 11l2.5 2.5",
  unread: "M3 6h18v12H3zM3 6l9 7 9-7",
  read: "M3 10l9-6 9 6v9H3zM3 10l9 6 9-6",
  spam: "M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3zM12 7v6M12 16v.5",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  back: "M20 12H5M11 6l-6 6 6 6",
  star: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z",
  important: "M4 6h11l5 6-5 6H4l4-6z",
  clip: "M16.5 6.5l-7.8 7.8a2 2 0 0 0 2.8 2.8l8-8a4 4 0 0 0-5.6-5.6l-8 8a6 6 0 0 0 8.5 8.5L20 14.4",
  reply: "M10 8V4l-7 7 7 7v-4c5 0 8.5 1.5 11 5-1-5-4-10-11-11z",
  replyAll: "M13 8V4l-7 7 7 7v-4c4 0 7 1.5 9 5-1-5-3.5-10-9-11zM8 4l-7 7 7 7",
  forward: "M14 8V4l7 7-7 7v-4c-5 0-8.5 1.5-11 5 1-5 4-10 11-11z",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6",
  plus: "M12 5v14M5 12h14",
};

export function Ico({ d, className, filled }: { d: string; className?: string; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={clsx("size-5 shrink-0", className)} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

/** A round icon button with a tooltip, like Gmail's toolbar. */
export function IconBtn({ label, d, onClick, disabled, className, filled, active }: { label: string; d: string; onClick: (e: React.MouseEvent) => void; disabled?: boolean; className?: string; filled?: boolean; active?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={clsx("flex size-9 items-center justify-center rounded-full hover:bg-slate-200/70 disabled:opacity-40", active ? "text-amber-400" : "text-slate-600", className)}
    >
      <Ico d={d} filled={filled} />
    </button>
  );
}

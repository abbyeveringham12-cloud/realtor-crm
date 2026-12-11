"use client";

import { brand } from "@brand";
import clsx from "clsx";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { meetingOpenTimes, myMeetingLinks, type MeetingLink } from "@/lib/email-tools";
import type { EditorApi } from "./rich-text";

/**
 * Gmail-style email toolbars:
 * - FormatBar: font, size, bold/italic/underline, colour, align, lists, indent, quote (shown when Aa is on).
 * - The bottom-row buttons: emoji, Drive, photo, confidential mode, signature, meeting times,
 *   and the Send button with its Schedule send menu.
 * Menus are position: fixed, so the composer's scroll box doesn't cut them off.
 */

/* ------------------------------------------------------------------ icons */

const P = {
  bold: "M15.6 10.79c.97-.67 1.65-1.77 1.65-2.79 0-2.26-1.75-4-4-4H7v14h7.04c2.09 0 3.71-1.7 3.71-3.79 0-1.52-.86-2.82-2.15-3.42zM10 6.5h3c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5h-3v-3zm3.5 9H10v-3h3.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5z",
  italic: "M10 4v3h2.21l-3.42 8H6v3h8v-3h-2.21l3.42-8H18V4z",
  underline: "M12 17c3.31 0 6-2.69 6-6V3h-2.5v8c0 1.93-1.57 3.5-3.5 3.5S8.5 12.93 8.5 11V3H6v8c0 3.31 2.69 6 6 6zm-7 2v2h14v-2H5z",
  size: "M9 4v3h5v12h3V7h5V4H9zm-6 8h3v7h3v-7h3V9H3v3z",
  alignLeft: "M15 15H3v2h12v-2zm0-8H3v2h12V7zM3 13h18v-2H3v2zm0 8h18v-2H3v2zM3 3v2h18V3H3z",
  alignCenter: "M7 15v2h10v-2H7zm-4 6h18v-2H3v2zm0-8h18v-2H3v2zm4-6v2h10V7H7zM3 3v2h18V3H3z",
  alignRight: "M3 21h18v-2H3v2zm6-4h12v-2H9v2zm-6-4h18v-2H3v2zm6-4h12V7H9v2zM3 3v2h18V3H3z",
  numbered: "M2 17h2v.5H3v1h1v.5H2v1h3v-4H2v1zm1-9h1V4H2v1h1v3zm-1 3h1.8L2 13.1v.9h3v-1H3.2L5 10.9V10H2v1zm5-6v2h14V5H7zm0 14h14v-2H7v2zm0-6h14v-2H7v2z",
  bulleted: "M4 10.5c-.83 0-1.5.67-1.5 1.5s.67 1.5 1.5 1.5 1.5-.67 1.5-1.5-.67-1.5-1.5-1.5zm0-6c-.83 0-1.5.67-1.5 1.5S3.17 7.5 4 7.5 5.5 6.83 5.5 6 4.83 4.5 4 4.5zm0 12c-.83 0-1.5.68-1.5 1.5s.68 1.5 1.5 1.5 1.5-.68 1.5-1.5-.67-1.5-1.5-1.5zM7 19h14v-2H7v2zm0-6h14v-2H7v2zm0-8v2h14V5H7z",
  outdent: "M11 17h10v-2H11v2zm-8-5l4 4V8l-4 4zm0 9h18v-2H3v2zM3 3v2h18V3H3zm8 6h10V7H11v2zm0 4h10v-2H11v2z",
  indent: "M3 21h18v-2H3v2zM3 8v8l4-4-4-4zm8 9h10v-2H11v2zM3 3v2h18V3H3zm8 6h10V7H11v2zm0 4h10v-2H11v2z",
  quote: "M6 17h3l2-4V7H5v6h3zm8 0h3l2-4V7h-6v6h3z",
  strike: "M10 19h4v-3h-4v3zM5 4v3h5v3h4V7h5V4H5zM3 14h18v-2H3v2z",
  clear: "M3.27 5 2 6.27l6.97 6.97L6.5 19h3l1.57-3.66L16.73 21 18 19.73 3.55 5.27 3.27 5zM6 5v.18L8.82 8h2.4l-.72 1.68 2.1 2.1L14.21 8H20V5H6z",
  attach: "M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5v10.5c0 .55-.45 1-1 1s-1-.45-1-1V6H10v9.5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V5c0-2.21-1.79-4-4-4S7 2.79 7 5v12.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z",
  link: "M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z",
  photo: "M19 5v14H5V5h14m0-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-4.86 8.86-3 3.87L9 13.14 6 17h12l-3.86-5.14z",
  lockClock: "M14.5 14.2l2.9 1.7-.8 1.3L13 15v-5h1.5v4.2zM22 14c0 4.41-3.59 8-8 8-2.02 0-3.86-.76-5.27-2H4c-1.15 0-2-.85-2-2V9c0-1.12.89-1.96 2-2v-.5C4 4.01 6.01 2 8.5 2c2.34 0 4.24 1.79 4.46 4.08.34-.05.69-.08 1.04-.08 4.41 0 8 3.59 8 8zM6 7h5v-.74C10.88 4.99 9.8 4 8.5 4 7.12 4 6 5.12 6 6.5V7zm14 7c0-3.31-2.69-6-6-6s-6 2.69-6 6 2.69 6 6 6 6-2.69 6-6z",
  pen: "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM5.92 19H5v-.92l9.06-9.06.92.92L5.92 19zM20.71 5.63l-2.34-2.34c-.2-.2-.45-.29-.71-.29s-.51.1-.7.29l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41z",
  calendar: "M17 12h-5v5h5v-5zM16 1v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-1V1h-2zm3 18H5V8h14v11z",
  clock: "M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z",
  drop: "M7 10l5 5 5-5z",
};

export function Icon({ d, className }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={clsx("size-5 fill-current", className)} aria-hidden>
      <path d={d} />
    </svg>
  );
}

function SmileIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <circle cx="9" cy="10" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="10" r="1.1" fill="currentColor" stroke="none" />
      <path d="M8 14.2c1 1.5 2.4 2.3 4 2.3s3-.8 4-2.3" strokeLinecap="round" />
    </svg>
  );
}

function DriveIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
      <path d="M8.2 3.5h7.6l6 10.4-3.8 6.6H6l-3.8-6.6z" />
      <path d="M8.2 3.5 14 13.9M15.8 3.5 9.9 13.9M2.2 13.9h19.6" />
    </svg>
  );
}

/* ------------------------------------------------------------------ menus */

/** A menu fixed to the screen next to its button, opening upward by default (the composer sits at the bottom). */
function Pop({
  anchor,
  open,
  onClose,
  width = 240,
  up = true,
  className,
  children,
}: {
  anchor: React.RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  width?: number;
  up?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<React.CSSProperties>({ visibility: "hidden" });
  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const place = () => {
      const r = anchor.current!.getBoundingClientRect();
      const w = Math.min(width, window.innerWidth - 16);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
      const spaceAbove = r.top;
      const spaceBelow = window.innerHeight - r.bottom;
      const goUp = up ? spaceAbove > 220 || spaceAbove > spaceBelow : spaceBelow < 220 && spaceAbove > spaceBelow;
      setPos(
        goUp
          ? { left, width: w, bottom: window.innerHeight - r.top + 6, maxHeight: Math.max(160, spaceAbove - 16) }
          : { left, width: w, top: r.bottom + 6, maxHeight: Math.max(160, spaceBelow - 16) },
      );
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, anchor, width, up]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("touchstart", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("touchstart", down);
      document.removeEventListener("keydown", key);
    };
  }, [open, onClose, anchor]);
  if (!open) return null;
  return (
    <div ref={box} style={pos} className={clsx("fixed z-[70] overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-xl", className)}>
      {children}
    </div>
  );
}

function useToggle() {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return { open, setOpen, close, toggle: () => setOpen((o) => !o) };
}

/** A centred dialog over everything (schedule send, confidential mode, meeting times, Drive). */
function Modal({ title, onClose, children, width = "max-w-md" }: { title: string; onClose: () => void; children: React.ReactNode; width?: string }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] z-[80] flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={title} className={clsx("flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl", width)}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h3 className="font-semibold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">✕</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

/** A round toolbar button, like Gmail's. Keeps the editor's selection when clicked. */
export function ToolIcon({
  label,
  onClick,
  active,
  children,
  btnRef,
  className,
  small,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
  btnRef?: React.Ref<HTMLButtonElement>;
  className?: string;
  /** Tighter button for the formatting row. */
  small?: boolean;
}) {
  return (
    <button
      ref={btnRef}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={clsx(
        "flex shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 hover:text-slate-900",
        small ? "h-7 min-w-7 px-0.5 hover:bg-slate-200" : "h-8 min-w-8 px-1",
        active && "bg-brand-100 text-brand-700 hover:bg-brand-100",
        className,
      )}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ formatting bar */

const FONTS = [
  { label: "Sans Serif", value: "arial, sans-serif" },
  ...(brand.font && !["Inter", "Arial"].includes(brand.font) ? [{ label: brand.font, value: `${brand.font}, arial, sans-serif` }] : []),
  { label: "Serif", value: "'times new roman', serif" },
  { label: "Fixed Width", value: "monospace, monospace" },
  { label: "Wide", value: "'arial black', sans-serif" },
  { label: "Narrow", value: "'arial narrow', sans-serif" },
  { label: "Comic Sans MS", value: "'comic sans ms', sans-serif" },
  { label: "Garamond", value: "garamond, 'times new roman', serif" },
  { label: "Georgia", value: "georgia, serif" },
  { label: "Tahoma", value: "tahoma, sans-serif" },
  { label: "Trebuchet MS", value: "'trebuchet ms', sans-serif" },
  { label: "Verdana", value: "verdana, sans-serif" },
];

const SIZES = [
  { label: "Small", value: "1", px: 11 },
  { label: "Normal", value: "3", px: 14 },
  { label: "Large", value: "4", px: 18 },
  { label: "Huge", value: "6", px: 26 },
];

/** Gmail's 8x8 palette, with the brand colours (brand.config.ts) as an extra first row. */
const BRAND_ROW = [brand.colors.primary, brand.colors.dark, brand.colors.light, brand.colors.accent, brand.colors.nav, brand.colors.lightest, "#334155", "#ffffff"];
const PALETTE = [
  "#000000", "#444444", "#666666", "#999999", "#cccccc", "#eeeeee", "#f3f3f3", "#ffffff",
  "#ff0000", "#ff9900", "#ffff00", "#00ff00", "#00ffff", "#0000ff", "#9900ff", "#ff00ff",
  "#f4cccc", "#fce5cd", "#fff2cc", "#d9ead3", "#d0e0e3", "#cfe2f3", "#d9d2e9", "#ead1dc",
  "#ea9999", "#f9cb9c", "#ffe599", "#b6d7a8", "#a2c4c9", "#9fc5e8", "#b4a7d6", "#d5a6bd",
  "#e06666", "#f6b26b", "#ffd966", "#93c47d", "#76a5af", "#6fa8dc", "#8e7cc3", "#c27ba0",
  "#cc0000", "#e69138", "#f1c232", "#6aa84f", "#45818e", "#3d85c6", "#674ea7", "#a64d79",
  "#990000", "#b45f06", "#bf9000", "#38761d", "#134f5c", "#0b5394", "#351c75", "#741b47",
  "#660000", "#783f04", "#7f6000", "#274e13", "#0c343d", "#073763", "#20124d", "#4c1130",
];

type FormatState = { bold: boolean; italic: boolean; underline: boolean; strike: boolean; ol: boolean; ul: boolean; font: string; align: "left" | "center" | "right" };

function readState(api: EditorApi | null): FormatState {
  const s: FormatState = { bold: false, italic: false, underline: false, strike: false, ol: false, ul: false, font: "Sans Serif", align: "left" };
  const el = api?.element();
  const sel = typeof window !== "undefined" ? window.getSelection() : null;
  if (!el || !sel?.rangeCount || !el.contains(sel.getRangeAt(0).commonAncestorContainer)) return s;
  const q = (c: string) => {
    try {
      return document.queryCommandState(c);
    } catch {
      return false;
    }
  };
  s.bold = q("bold");
  s.italic = q("italic");
  s.underline = q("underline");
  s.strike = q("strikeThrough");
  s.ol = q("insertOrderedList");
  s.ul = q("insertUnorderedList");
  s.align = q("justifyCenter") ? "center" : q("justifyRight") ? "right" : "left";
  try {
    const f = document.queryCommandValue("fontName").replace(/["']/g, "").toLowerCase();
    // Text with no font picked inherits the CRM's own font; that's sent as the default Sans Serif.
    const inherited = getComputedStyle(el).fontFamily.replace(/["']/g, "").toLowerCase();
    if (f === inherited) return s;
    const hit = FONTS.find((x) => x.value.replace(/["']/g, "").toLowerCase().split(",")[0]!.trim() === f.split(",")[0]!.trim());
    if (hit) s.font = hit.label;
  } catch {}
  return s;
}

/** Gmail's formatting row. Shown above the bottom buttons when Aa is on. */
export function FormatBar({ api }: { api: React.RefObject<EditorApi | null> }) {
  const [st, setSt] = useState<FormatState>(() => readState(null));
  useEffect(() => {
    const on = () => setSt(readState(api.current));
    document.addEventListener("selectionchange", on);
    return () => document.removeEventListener("selectionchange", on);
  }, [api]);
  const run = (c: string, v?: string) => {
    api.current?.exec(c, v);
    setSt(readState(api.current));
  };
  const font = useToggle();
  const size = useToggle();
  const color = useToggle();
  const align = useToggle();
  const fontBtn = useRef<HTMLButtonElement>(null);
  const sizeBtn = useRef<HTMLButtonElement>(null);
  const colorBtn = useRef<HTMLButtonElement>(null);
  const alignBtn = useRef<HTMLButtonElement>(null);
  const alignIcon = st.align === "center" ? P.alignCenter : st.align === "right" ? P.alignRight : P.alignLeft;
  const Sep = () => <span className="mx-0.5 h-5 w-px shrink-0 bg-slate-300" />;
  const more = useToggle();
  const moreBtn = useRef<HTMLButtonElement>(null);

  return (
    <div className="flex items-center gap-px overflow-x-auto rounded-full bg-slate-100 px-2 py-0.5 text-slate-700 [scrollbar-width:none]" role="toolbar" aria-label="Formatting options">
      <button
        ref={fontBtn}
        type="button"
        title="Font"
        aria-label="Font"
        onMouseDown={(e) => e.preventDefault()}
        onClick={font.toggle}
        className="flex h-7 shrink-0 items-center gap-0.5 rounded pl-1.5 text-sm hover:bg-slate-200"
      >
        <span className="w-[4.6rem] truncate text-left">{st.font}</span>
        <Icon d={P.drop} className="size-4" />
      </button>
      <Pop anchor={fontBtn} open={font.open} onClose={font.close} width={200}>
        {FONTS.map((f) => (
          <MenuItem key={f.label} checked={st.font === f.label} onClick={() => { run("fontName", f.value); font.close(); }}>
            <span style={{ fontFamily: f.value }}>{f.label}</span>
          </MenuItem>
        ))}
      </Pop>
      <Sep />
      <button ref={sizeBtn} type="button" title="Size" aria-label="Size" onMouseDown={(e) => e.preventDefault()} onClick={size.toggle} className="flex h-7 shrink-0 items-center rounded px-0.5 hover:bg-slate-200">
        <Icon d={P.size} />
        <Icon d={P.drop} className="size-4" />
      </button>
      <Pop anchor={sizeBtn} open={size.open} onClose={size.close} width={160}>
        {SIZES.map((s) => (
          <MenuItem key={s.label} onClick={() => { run("fontSize", s.value); size.close(); }}>
            <span style={{ fontSize: s.px }}>{s.label}</span>
          </MenuItem>
        ))}
      </Pop>
      <Sep />
      <ToolIcon small label="Bold (Ctrl+B)" active={st.bold} onClick={() => run("bold")}><Icon d={P.bold} /></ToolIcon>
      <ToolIcon small label="Italic (Ctrl+I)" active={st.italic} onClick={() => run("italic")}><Icon d={P.italic} /></ToolIcon>
      <ToolIcon small label="Underline (Ctrl+U)" active={st.underline} onClick={() => run("underline")}><Icon d={P.underline} /></ToolIcon>
      <button ref={colorBtn} type="button" title="Text colour" aria-label="Text colour" onMouseDown={(e) => e.preventDefault()} onClick={color.toggle} className="flex h-7 shrink-0 items-center rounded px-0.5 hover:bg-slate-200">
        <span className="flex flex-col items-center leading-none">
          <span className="text-[15px] font-semibold underline decoration-[3px] underline-offset-2" style={{ textDecorationColor: brand.colors.primary }}>A</span>
        </span>
        <Icon d={P.drop} className="size-4" />
      </button>
      <Pop anchor={colorBtn} open={color.open} onClose={color.close} width={420} className="p-3">
        <div className="grid grid-cols-2 gap-4">
          {[
            { title: "Background colour", cmd: "hiliteColor" },
            { title: "Text colour", cmd: "foreColor" },
          ].map((col) => (
            <div key={col.cmd}>
              <p className="mb-1.5 text-xs font-medium text-slate-500">{col.title}</p>
              <div className="mb-1 grid grid-cols-8 gap-0.5">
                {BRAND_ROW.map((c) => <Swatch key={c} c={c} title={`${brand.name} ${c}`} onPick={() => { run(col.cmd, c); color.close(); }} />)}
              </div>
              <div className="grid grid-cols-8 gap-0.5">
                {PALETTE.map((c) => <Swatch key={c} c={c} onPick={() => { run(col.cmd, c); color.close(); }} />)}
              </div>
            </div>
          ))}
        </div>
      </Pop>
      <Sep />
      <button ref={alignBtn} type="button" title="Align" aria-label="Align" onMouseDown={(e) => e.preventDefault()} onClick={align.toggle} className="flex h-7 shrink-0 items-center rounded px-0.5 hover:bg-slate-200">
        <Icon d={alignIcon} />
        <Icon d={P.drop} className="size-4" />
      </button>
      <Pop anchor={alignBtn} open={align.open} onClose={align.close} width={60} className="flex flex-col items-center">
        <ToolIcon small label="Align left" active={st.align === "left"} onClick={() => { run("justifyLeft"); align.close(); }}><Icon d={P.alignLeft} /></ToolIcon>
        <ToolIcon small label="Align centre" active={st.align === "center"} onClick={() => { run("justifyCenter"); align.close(); }}><Icon d={P.alignCenter} /></ToolIcon>
        <ToolIcon small label="Align right" active={st.align === "right"} onClick={() => { run("justifyRight"); align.close(); }}><Icon d={P.alignRight} /></ToolIcon>
      </Pop>
      <ToolIcon small label="Numbered list" active={st.ol} onClick={() => run("insertOrderedList")}><Icon d={P.numbered} /></ToolIcon>
      <ToolIcon small label="Bulleted list" active={st.ul} onClick={() => run("insertUnorderedList")}><Icon d={P.bulleted} /></ToolIcon>
      <ToolIcon small label="Indent less" onClick={() => run("outdent")}><Icon d={P.outdent} /></ToolIcon>
      <ToolIcon small label="Indent more" onClick={() => run("indent")}><Icon d={P.indent} /></ToolIcon>
      <ToolIcon small label="Quote" onClick={() => api.current?.toggleQuote()}><Icon d={P.quote} /></ToolIcon>
      <ToolIcon small btnRef={moreBtn} label="More formatting options" active={more.open} onClick={more.toggle}>
        <svg viewBox="0 0 24 24" className="size-5 fill-current" aria-hidden><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
      </ToolIcon>
      <Pop anchor={moreBtn} open={more.open} onClose={more.close} width={96} className="flex justify-center gap-1 px-1">
        <ToolIcon small label="Strikethrough" active={st.strike} onClick={() => { run("strikeThrough"); more.close(); }}><Icon d={P.strike} /></ToolIcon>
        <ToolIcon small label="Remove formatting" onClick={() => { run("removeFormat"); more.close(); }}><Icon d={P.clear} /></ToolIcon>
      </Pop>
    </div>
  );
}

function Swatch({ c, onPick, title }: { c: string; onPick: () => void; title?: string }) {
  return (
    <button
      type="button"
      title={title ?? c}
      aria-label={title ?? c}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
      className="size-[18px] rounded-sm border border-slate-200 hover:scale-125 hover:border-slate-500"
      style={{ background: c }}
    />
  );
}

function MenuItem({ children, onClick, checked, disabled }: { children: React.ReactNode; onClick: () => void; checked?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-100 disabled:opacity-50"
    >
      <span className="w-4 shrink-0 text-brand-600">{checked ? "✓" : ""}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ emoji */

const EMOJI: { name: string; list: string }[] = [
  { name: "Smileys", list: "😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😌 😍 🥰 😘 😋 😛 😜 🤪 🤓 😎 🥳 🤩 🤗 🤔 🤭 🤫 😐 😑 😶 🙄 😏 😬 😮‍💨 😴 🤤 😪 😮 😯 😲 🥺 😢 😭 😤 😡 🤯 😳 🥶 🥵 😱 🤒 🤕 🤠 😈 👻 🤖" },
  { name: "Gestures", list: "👍 👎 👌 🤌 ✌️ 🤞 🤟 🤙 👋 🤚 ✋ 🖐️ 👏 🙌 👐 🤲 🙏 🤝 💪 👉 👈 👆 👇 ☝️ ✍️ 💅 👀 🧠" },
  { name: "Hearts", list: "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💕 💞 💓 💗 💖 💘 💝 💯 ✨ ⭐ 🌟 💫 🔥 🎉 🎊 🎈 🎁 🏆 🥇" },
  { name: "Home & travel", list: "🏠 🏡 🏘️ 🏢 🏨 🏔️ ⛰️ 🏕️ 🏞️ 🌲 🌄 🌅 ⛷️ 🏂 🚗 🚙 ✈️ 🧳 🗺️ 📍 🛏️ 🛋️ 🚿 🛁 🧹 🧺 🧼 🔑 🗝️ 🚪 🪟 🔥 ❄️ ☀️ 🌤️ ⛅ 🌧️ 🌨️" },
  { name: "Work", list: "📅 📆 🗓️ ⏰ ⏳ 📞 📱 💻 📧 ✉️ 📨 📩 📝 📄 📑 📊 📈 📉 💰 💵 💳 🧾 🏦 ✅ ☑️ ✔️ ❌ ⚠️ ❗ ❓ 💡 📌 📎 🔗 🔒 🔓 🔔 📣 🚀" },
  { name: "Food", list: "☕ 🍵 🥂 🍾 🍷 🍺 🍕 🍔 🌮 🍣 🥗 🍰 🎂 🍪 🍩 🍎 🍓 🥐 🍳" },
];

export function EmojiButton({ onPick }: { onPick: (emoji: string) => void }) {
  const t = useToggle();
  const btn = useRef<HTMLButtonElement>(null);
  const [tab, setTab] = useState(0);
  return (
    <>
      <ToolIcon btnRef={btn} label="Insert emoji" active={t.open} onClick={t.toggle}><SmileIcon /></ToolIcon>
      <Pop anchor={btn} open={t.open} onClose={t.close} width={320} className="p-2">
        <div className="mb-2 flex flex-wrap gap-1">
          {EMOJI.map((g, i) => (
            <button key={g.name} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setTab(i)} className={clsx("rounded-full px-2 py-0.5 text-xs", i === tab ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>
              {g.name}
            </button>
          ))}
        </div>
        <div className="grid max-h-56 grid-cols-8 gap-0.5 overflow-y-auto">
          {EMOJI[tab]!.list.split(" ").map((e, i) => (
            <button key={`${e}${i}`} type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => onPick(e)} className="flex size-9 items-center justify-center rounded text-xl hover:bg-slate-100">
              {e}
            </button>
          ))}
        </div>
      </Pop>
    </>
  );
}

/* ------------------------------------------------------------------ photo */

/** Shrink a photo so emails stay small: max 1200px wide, JPEG unless it's a small PNG/GIF. */
async function photoDataUrl(file: File): Promise<{ src: string; width: number }> {
  const raw = await new Promise<string>((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => bad(new Error("Couldn't read that file"));
    r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((ok, bad) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => bad(new Error("That file isn't a picture the browser can open"));
    i.src = raw;
  });
  const shown = Math.min(img.naturalWidth, 600);
  if ((file.type === "image/gif" || file.type === "image/png") && file.size < 400_000) return { src: raw, width: shown };
  const scale = Math.min(1, 1200 / img.naturalWidth);
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return { src: c.toDataURL("image/jpeg", 0.85), width: shown };
}

export function PhotoButton({ onInsert, onError }: { onInsert: (html: string) => void; onError: (msg: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <ToolIcon label="Insert photo" onClick={() => input.current?.click()}><Icon d={P.photo} /></ToolIcon>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        multiple
        className="hidden"
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          for (const f of files) {
            try {
              const { src, width } = await photoDataUrl(f);
              onInsert(`<img src="${src}" alt="${f.name.replace(/["<>&]/g, "")}" width="${width}" style="max-width:100%;height:auto"><br>`);
            } catch (err) {
              onError(err instanceof Error ? err.message : "Couldn't add that photo");
            }
          }
        }}
      />
    </>
  );
}

/* ------------------------------------------------------------------ Google Drive */

/** Opens Google Drive in a new tab (sign in there), so a file's share link can be copied and pasted in. */
export function DriveButton() {
  return (
    <a
      href="https://drive.google.com/"
      target="_blank"
      rel="noreferrer"
      title="Open Google Drive"
      aria-label="Open Google Drive"
      onMouseDown={(e) => e.preventDefault()}
      className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded-full px-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
    >
      <DriveIcon />
    </a>
  );
}

/* ------------------------------------------------------------------ meeting times */

const fmtDay = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
const fmtTime = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const tzName = (tz: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? tz;

/** Calendar icon: offer a few open times (each one books on the booking page) or insert a booking link. */
export function MeetingButton({ onInsert }: { onInsert: (html: string) => void }) {
  const t = useToggle();
  const btn = useRef<HTMLButtonElement>(null);
  const [links, setLinks] = useState<MeetingLink[] | null>(null);
  const [dialog, setDialog] = useState(false);
  useEffect(() => {
    if (t.open && links === null) myMeetingLinks().then(setLinks).catch(() => setLinks([]));
  }, [t.open, links]);
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return (
    <>
      <ToolIcon btnRef={btn} label="Set up a time to meet" active={t.open} onClick={t.toggle}><Icon d={P.calendar} /></ToolIcon>
      <Pop anchor={btn} open={t.open} onClose={t.close} width={280}>
        <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Set up a time to meet</p>
        <MenuItem
          disabled={!links?.length}
          onClick={() => {
            t.close();
            setDialog(true);
          }}
        >
          Offer times you&apos;re free
        </MenuItem>
        {links === null ? (
          <p className="px-3 py-2 text-sm text-slate-400">Loading…</p>
        ) : links.length === 0 ? (
          <a href="/settings?s=booking" className="block px-3 py-2 text-sm text-brand-700 hover:bg-slate-50">Set up your booking page in Settings</a>
        ) : (
          links.map((l) => (
            <MenuItem
              key={l.slug}
              onClick={() => {
                onInsert(`<a href="${esc(l.url)}">Book a time with me: ${esc(l.title)}</a><br>`);
                t.close();
              }}
            >
              Insert booking link
              <span className="block text-xs text-slate-500">{l.title} ({l.durationMin} min)</span>
            </MenuItem>
          ))
        )}
      </Pop>
      {dialog && links?.length ? <OfferTimes links={links} onClose={() => setDialog(false)} onInsert={onInsert} /> : null}
    </>
  );
}

function OfferTimes({ links, onClose, onInsert }: { links: MeetingLink[]; onClose: () => void; onInsert: (html: string) => void }) {
  const [slug, setSlug] = useState(links[0]!.slug);
  const link = links.find((l) => l.slug === slug)!;
  const [data, setData] = useState<{ slots: string[]; timeZone: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => {
    setData(null);
    setError(null);
    setPicked([]);
    meetingOpenTimes(slug).then((r) => (r.ok ? setData(r) : setError(r.error)));
  }, [slug]);
  const tz = data?.timeZone ?? link.timeZone;
  const days = new Map<string, string[]>();
  for (const s of data?.slots ?? []) {
    const k = fmtDay(s, tz);
    if (days.size >= 7 && !days.has(k)) break;
    days.set(k, [...(days.get(k) ?? []), s]);
  }
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const insert = () => {
    const sorted = [...picked].sort();
    const byDay = new Map<string, string[]>();
    for (const s of sorted) byDay.set(fmtDay(s, tz), [...(byDay.get(fmtDay(s, tz)) ?? []), s]);
    const rows = [...byDay]
      .map(
        ([day, list]) =>
          `<li><b>${esc(day)}:</b> ${list.map((s) => `<a href="${esc(`${link.url}?t=${encodeURIComponent(s)}`)}">${esc(fmtTime(s, tz))}</a>`).join(" &middot; ")}</li>`,
      )
      .join("");
    onInsert(
      `<p>Would any of these times work for a ${link.durationMin}-minute call? Click one to book it (${esc(tzName(tz))}):</p><ul>${rows}</ul><p><a href="${esc(link.url)}">See more times</a></p>`,
    );
    onClose();
  };
  return (
    <Modal title="Offer times you're free" onClose={onClose} width="max-w-xl">
      <div className="space-y-3 p-4">
        {links.length > 1 && (
          <select value={slug} onChange={(e) => setSlug(e.target.value)} className="input">
            {links.map((l) => <option key={l.slug} value={l.slug}>{l.title} ({l.durationMin} min)</option>)}
          </select>
        )}
        <p className="text-sm text-slate-600">Pick the times to offer. Each one becomes a link that books it on your {link.durationMin}-minute booking page. Times shown in {tzName(tz)}.</p>
        {error ? (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{error}</p>
        ) : !data ? (
          <p className="text-sm text-slate-400">Checking your calendar…</p>
        ) : days.size === 0 ? (
          <p className="text-sm text-slate-500">No open times in your booking hours right now.</p>
        ) : (
          <div className="max-h-[50vh] space-y-3 overflow-y-auto pr-1">
            {[...days].map(([day, list]) => (
              <div key={day}>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{day}</p>
                <div className="flex flex-wrap gap-1.5">
                  {list.map((s) => {
                    const on = picked.includes(s);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setPicked(on ? picked.filter((x) => x !== s) : [...picked, s])}
                        className={clsx("rounded-full border px-3 py-1 text-sm", on ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 hover:border-brand-500 hover:text-brand-700")}
                      >
                        {fmtTime(s, tz)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <span className="mr-auto text-xs text-slate-500">{picked.length ? `${picked.length} time${picked.length === 1 ? "" : "s"} picked` : ""}</span>
          <button type="button" onClick={onClose} className="btn-secondary rounded-full px-4">Cancel</button>
          <button type="button" disabled={!picked.length} onClick={insert} className="btn-primary rounded-full px-5">Insert</button>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ confidential mode */

export type ConfidentialSetting = { days: number; passcode: boolean; phone: string } | null;

const EXPIRY = [
  { days: 1, label: "Expires in 1 day" },
  { days: 7, label: "Expires in 1 week" },
  { days: 30, label: "Expires in 1 month" },
  { days: 90, label: "Expires in 3 months" },
  { days: 1825, label: "Expires in 5 years" },
];

export const expiryDate = (days: number) =>
  new Date(Date.now() + days * 86400_000).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

export function ConfidentialButton({
  value,
  onChange,
  defaultPhone,
  openSignal = 0,
}: {
  value: ConfidentialSetting;
  onChange: (v: ConfidentialSetting) => void;
  defaultPhone?: string | null;
  /** Bump to open the dialog from elsewhere (the banner's Edit). */
  openSignal?: number;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (openSignal) setOpen(true);
  }, [openSignal]);
  return (
    <>
      <ToolIcon label="Turn confidential mode on / off" active={!!value} onClick={() => setOpen(true)}><Icon d={P.lockClock} /></ToolIcon>
      {open && <ConfidentialDialog value={value} defaultPhone={defaultPhone} onClose={() => setOpen(false)} onSave={(v) => { onChange(v); setOpen(false); }} />}
    </>
  );
}

function ConfidentialDialog({ value, defaultPhone, onClose, onSave }: { value: ConfidentialSetting; defaultPhone?: string | null; onClose: () => void; onSave: (v: ConfidentialSetting) => void }) {
  const [days, setDays] = useState(value?.days ?? 7);
  const [passcode, setPasscode] = useState(value?.passcode ?? false);
  const [phone, setPhone] = useState(value?.phone ?? defaultPhone ?? "");
  return (
    <Modal title="Confidential mode" onClose={onClose}>
      <div className="space-y-5 p-5 text-sm">
        <p className="text-slate-600">Recipients get a link instead of the message. They won&apos;t be able to forward, copy, print or download it, and it stops working when it expires.</p>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Set expiration</p>
          <div className="flex flex-wrap items-center gap-3">
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="input w-auto">
              {EXPIRY.map((x) => <option key={x.days} value={x.days}>{x.label}</option>)}
            </select>
            <span className="text-slate-500">{expiryDate(days)}</span>
          </div>
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Require passcode</p>
          <div className="space-y-1.5">
            <label className="flex items-center gap-2">
              <input type="radio" checked={!passcode} onChange={() => setPasscode(false)} className="accent-brand-600" /> No SMS passcode
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={passcode} onChange={() => setPasscode(true)} className="accent-brand-600" /> SMS passcode
            </label>
          </div>
          {passcode && (
            <div className="mt-2">
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Recipient's mobile, e.g. 403-555-0123" inputMode="tel" className="input" />
              <p className="mt-1 text-xs text-slate-500">They&apos;ll get a code by text from your Quo number when they open it.</p>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2">
          {value && (
            <button type="button" onClick={() => onSave(null)} className="mr-auto text-sm text-slate-500 hover:underline">
              Turn off
            </button>
          )}
          <button type="button" onClick={onClose} className="btn-secondary rounded-full px-4">Cancel</button>
          <button type="button" disabled={passcode && phone.replace(/\D/g, "").length < 10} onClick={() => onSave({ days, passcode, phone })} className="btn-primary rounded-full px-5">
            Save
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Shown in the composer while confidential mode is on, like Gmail's "Content expires …" box. */
export function ConfidentialBanner({ value, onEdit, onOff }: { value: NonNullable<ConfidentialSetting>; onEdit: () => void; onOff: () => void }) {
  return (
    <div className="mt-2 flex items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-700">
      <Icon d={P.lockClock} className="size-4" />
      <span className="flex-1">
        Content expires {expiryDate(value.days)}
        {value.passcode ? " · SMS passcode" : ""}
      </span>
      <button type="button" onClick={onEdit} className="font-semibold hover:underline">Edit</button>
      <button type="button" onClick={onOff} aria-label="Turn confidential mode off" className="text-slate-400 hover:text-slate-700">✕</button>
    </div>
  );
}

/* ------------------------------------------------------------------ signature */

export function SignatureButton({ on, onChange, hasSignature, name }: { on: boolean; onChange: (on: boolean) => void; hasSignature: boolean; name: string }) {
  const t = useToggle();
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <ToolIcon btnRef={btn} label="Insert signature" active={t.open} onClick={t.toggle}><Icon d={P.pen} /></ToolIcon>
      <Pop anchor={btn} open={t.open} onClose={t.close} width={220}>
        <MenuItem checked={!on} onClick={() => { onChange(false); t.close(); }}>No signature</MenuItem>
        {hasSignature && <MenuItem checked={on} onClick={() => { onChange(true); t.close(); }}>{name || "My signature"}</MenuItem>}
        <a href="/settings?s=signature" className="block border-t border-slate-100 px-3 py-2 pl-9 text-brand-700 hover:bg-slate-50">{hasSignature ? "Manage signatures" : "Set up a signature"}</a>
      </Pop>
    </>
  );
}

/* ------------------------------------------------------------------ send + schedule send */

function at(d: Date, h: number) {
  const x = new Date(d);
  x.setHours(h, 0, 0, 0);
  return x;
}

function presets(now = new Date()) {
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const monday = new Date(now);
  monday.setDate(now.getDate() + (((8 - now.getDay()) % 7) || 7));
  const list = [
    { label: "Tomorrow morning", when: at(tomorrow, 8) },
    { label: "Tomorrow afternoon", when: at(tomorrow, 13) },
    { label: "Monday morning", when: at(monday, 8) },
  ];
  // Like Gmail: skip Monday when tomorrow is Monday.
  return list.filter((p, i) => !(i === 2 && monday.toDateString() === tomorrow.toDateString()));
}

export const whenLabel = (d: Date) =>
  d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Send, with a ▾ that opens Schedule send (Tomorrow morning / afternoon / Monday / Pick date & time). */
export function SendButton({
  onSend,
  onSchedule,
  pending,
  label,
  disabled,
}: {
  onSend: () => void;
  onSchedule: (when: Date) => void;
  pending?: boolean;
  label: string;
  disabled?: boolean;
}) {
  const t = useToggle();
  const btn = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  return (
    <div className="flex shrink-0">
      <button type="button" onClick={onSend} disabled={pending || disabled} className="btn-primary h-9 rounded-l-full rounded-r-none py-0 pl-6 pr-4">
        {label}
      </button>
      <button
        ref={btn}
        type="button"
        aria-label="More send options"
        title="More send options"
        disabled={pending || disabled}
        onClick={t.toggle}
        className="btn-primary h-9 rounded-l-none rounded-r-full border-l border-white/40 px-2 py-0"
      >
        <Icon d={P.drop} />
      </button>
      <Pop anchor={btn} open={t.open} onClose={t.close} width={200}>
        <MenuItem onClick={() => { t.close(); setPicking(true); }}>
          <span className="flex items-center gap-2"><Icon d={P.clock} className="size-4" /> Schedule send</span>
        </MenuItem>
      </Pop>
      {picking && <ScheduleDialog onClose={() => setPicking(false)} onPick={(d) => { setPicking(false); onSchedule(d); }} />}
    </div>
  );
}

function ScheduleDialog({ onClose, onPick }: { onClose: () => void; onPick: (d: Date) => void }) {
  const list = presets();
  const [custom, setCustom] = useState(false);
  const def = list[0]!.when;
  const [date, setDate] = useState(ymd(def));
  const [time, setTime] = useState("08:00");
  const chosen = new Date(`${date}T${time}`);
  const valid = !Number.isNaN(chosen.getTime()) && chosen.getTime() > Date.now();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, " ");
  return (
    <Modal title={custom ? "Pick date & time" : "Schedule send"} onClose={onClose} width="max-w-sm">
      {!custom ? (
        <div className="py-2">
          {list.map((p) => (
            <button key={p.label} type="button" onClick={() => onPick(p.when)} className="flex w-full items-center justify-between gap-4 px-5 py-3 text-left text-sm hover:bg-slate-50">
              <span>{p.label}</span>
              <span className="text-slate-500">{whenLabel(p.when)}</span>
            </button>
          ))}
          <button type="button" onClick={() => setCustom(true)} className="flex w-full items-center gap-2 border-t border-slate-100 px-5 py-3 text-left text-sm hover:bg-slate-50">
            <Icon d={P.calendar} className="size-4 text-slate-500" /> Pick date &amp; time
          </button>
          <p className="px-5 pb-2 pt-1 text-xs text-slate-400">{zone} time</p>
        </div>
      ) : (
        <div className="space-y-4 p-5 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <label>
              <span className="label">Date</span>
              <input type="date" min={ymd(new Date())} value={date} onChange={(e) => setDate(e.target.value)} className="input" />
            </label>
            <label>
              <span className="label">Time</span>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="input" />
            </label>
          </div>
          <p className={clsx("text-xs", valid ? "text-slate-500" : "text-red-600")}>
            {valid ? `Sends ${whenLabel(chosen)} (${zone} time)` : "Pick a time in the future."}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCustom(false)} className="btn-secondary rounded-full px-4">Back</button>
            <button type="button" disabled={!valid} onClick={() => onPick(chosen)} className="btn-primary rounded-full px-5">Schedule send</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ the rest of the bottom row */

export const BottomIcons = { attach: P.attach, link: P.link };

/** The "Aa" button that shows and hides the formatting row. */
export function FormattingToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <ToolIcon label={on ? "Hide formatting options" : "Formatting options"} active={on} onClick={() => onChange(!on)} className="rounded-md px-1.5">
      <span className="text-[15px] font-medium tracking-tight">Aa</span>
    </ToolIcon>
  );
}

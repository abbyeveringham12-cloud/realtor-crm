"use client";

import { brand } from "@brand";
import clsx from "clsx";
import { useEffect, useImperativeHandle, useRef, useState } from "react";

/** What toolbars outside the editor (the email composer's Gmail-style rows) can do to it. */
export type EditorApi = {
  /** Run a document.execCommand on the editor's last selection. */
  exec: (command: string, value?: string) => void;
  /** Insert HTML where the cursor was last (or at the end). */
  insertHtml: (html: string) => void;
  /** Replace everything in the editor. */
  setHtml: (html: string) => void;
  getHtml: () => string;
  openLinkBox: () => void;
  /** Wrap the current paragraph(s) in a quote, or take the quote off. */
  toggleQuote: () => void;
  focus: () => void;
  /** The editor element, for reading formatting state of the selection. */
  element: () => HTMLDivElement | null;
};

/**
 * Small rich-text editor (bold, italic, underline, lists, links, clear formatting) on contentEditable.
 * The HTML is mirrored into a hidden input named `name` and sanitized again on the server.
 * Clicking, tapping or right-clicking a link (or a linked image) opens a small box to change or remove it.
 */
export function RichText({
  name,
  initialHtml,
  placeholder,
  minHeight = 120,
  className,
  autoFocus,
  footer,
  onChange,
  editorRef,
  toolbar = "basic",
}: {
  name: string;
  initialHtml?: string | null;
  placeholder?: string;
  minHeight?: number;
  className?: string;
  autoFocus?: boolean;
  footer?: React.ReactNode;
  onChange?: (html: string) => void;
  editorRef?: React.Ref<EditorApi>;
  /** basic = the small row under the editor; none = a toolbar outside drives it through editorRef. */
  toolbar?: "basic" | "none";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const hidden = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [link, setLink] = useState<LinkEdit | null>(null);
  const saved = useRef<Range | null>(null);

  // Remember where the cursor was, so toolbar menus (which take focus) still act on the right spot.
  useEffect(() => {
    const keep = () => {
      const sel = window.getSelection();
      if (sel?.rangeCount && ref.current?.contains(sel.getRangeAt(0).commonAncestorContainer)) saved.current = sel.getRangeAt(0).cloneRange();
    };
    document.addEventListener("selectionchange", keep);
    return () => document.removeEventListener("selectionchange", keep);
  }, []);

  /** Focus the editor and put the selection back where it was (or at the end). */
  const restore = () => {
    const el = ref.current;
    if (!el) return;
    if (document.activeElement !== el) el.focus();
    const sel = window.getSelection();
    if (!sel) return;
    const r = saved.current;
    if (r && el.contains(r.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(r);
    } else if (!sel.rangeCount || !el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      sel.selectAllChildren(el);
      sel.collapseToEnd();
    }
  };

  useEffect(() => {
    if (ref.current) ref.current.innerHTML = initialHtml ?? "";
    if (hidden.current) hidden.current.value = initialHtml ?? "";
    if (autoFocus) ref.current?.focus();
    // Only on mount: the editor owns its content afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sync = () => {
    const html = ref.current?.innerHTML ?? "";
    const empty = !ref.current?.textContent?.trim() && !html.includes("<img");
    if (hidden.current) hidden.current.value = empty ? "" : html;
    ref.current?.toggleAttribute("data-empty", empty);
    onChange?.(empty ? "" : html);
  };

  const cmd = (command: string, value?: string) => {
    ref.current?.focus();
    document.execCommand(command, false, value);
    sync();
  };

  const exec = (command: string, value?: string) => {
    restore();
    // <font> tags for font, size and colour: Gmail does the same, and every mail app understands them.
    document.execCommand("styleWithCSS", false, command === "hiliteColor" ? "true" : "false");
    document.execCommand(command, false, value);
    sync();
  };

  const toggleQuote = () => {
    restore();
    const sel = window.getSelection();
    const node = sel?.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
    const el = node instanceof Element ? node : node?.parentElement;
    const q = el?.closest('blockquote[data-quote], blockquote[style*="border-left"]');
    if (q && ref.current?.contains(q)) {
      while (q.firstChild) q.parentNode!.insertBefore(q.firstChild, q);
      q.remove();
    } else {
      document.execCommand("formatBlock", false, "blockquote");
      const after = window.getSelection();
      const n2 = after?.rangeCount ? after.getRangeAt(0).commonAncestorContainer : null;
      const bq = (n2 instanceof Element ? n2 : n2?.parentElement)?.closest("blockquote");
      if (bq && ref.current?.contains(bq)) {
        bq.setAttribute("data-quote", "");
        bq.setAttribute("style", `margin:0 0 0 0.8ex;border-left:2px solid ${brand.colors.light};padding-left:1ex;color:#475569`);
      }
    }
    sync();
  };

  useImperativeHandle(editorRef, () => ({
    exec,
    insertHtml: (html: string) => {
      restore();
      document.execCommand("insertHTML", false, html);
      sync();
    },
    setHtml: (html: string) => {
      if (ref.current) ref.current.innerHTML = html;
      saved.current = null;
      sync();
    },
    getHtml: () => ref.current?.innerHTML ?? "",
    openLinkBox: () => {
      restore();
      openLinkBox();
    },
    toggleQuote,
    focus: () => restore(),
    element: () => ref.current,
  }));

  /** Where to show the link box: just under `rect`, kept inside the editor's width. */
  const place = (rect: DOMRect | null) => {
    const box = wrap.current!.getBoundingClientRect();
    const r = rect && (rect.width || rect.height) ? rect : ref.current!.getBoundingClientRect();
    const width = Math.min(320, box.width);
    return {
      top: Math.max(0, r.bottom - box.top + 6),
      left: Math.min(Math.max(0, r.left - box.left), Math.max(0, box.width - width)),
    };
  };

  const editAnchor = (a: HTMLAnchorElement) => {
    setLink({
      anchor: a,
      range: null,
      url: a.getAttribute("href") ?? "",
      text: a.textContent ?? "",
      showText: !a.querySelector("img"),
      ...place(a.getBoundingClientRect()),
    });
  };

  const linkAt = (target: EventTarget | null) => {
    const a = target instanceof Element ? target.closest("a") : null;
    return a && ref.current?.contains(a) ? (a as HTMLAnchorElement) : null;
  };

  /** Toolbar 🔗: change the link the cursor is in, or add a new one to the selection. */
  const openLinkBox = () => {
    const sel = window.getSelection();
    const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    const inside = range && ref.current?.contains(range.commonAncestorContainer) ? range : null;
    const node = inside?.commonAncestorContainer;
    const a = linkAt(node instanceof Element ? node : node?.parentElement ?? null);
    if (a) return editAnchor(a);
    setLink({
      anchor: null,
      range: inside?.cloneRange() ?? null,
      url: "",
      text: inside?.toString() ?? "",
      showText: !inside || inside.collapsed,
      ...place(inside?.getBoundingClientRect() ?? null),
    });
  };

  const applyLink = () => {
    if (!link) return;
    const raw = link.url.trim();
    if (!raw) return removeLink();
    const url = /^(https?:|mailto:|tel:|\{)/i.test(raw) ? raw : `https://${raw}`;
    if (link.anchor?.isConnected) {
      link.anchor.setAttribute("href", url);
      const text = link.text.trim();
      if (link.showText && text && text !== link.anchor.textContent) link.anchor.textContent = text;
      sync();
    } else {
      ref.current?.focus();
      const sel = window.getSelection();
      if (link.range && sel) {
        sel.removeAllRanges();
        sel.addRange(link.range);
      }
      if (!link.range || link.range.collapsed) {
        const text = link.text.trim() || raw;
        cmd("insertHTML", `<a href="${escapeHtml(url)}">${escapeHtml(text)}</a>`);
      } else {
        cmd("createLink", url);
      }
    }
    setLink(null);
  };

  /** Keep the words or picture, drop only the link around them. */
  const removeLink = () => {
    const a = link?.anchor;
    if (a?.isConnected && a.parentNode) {
      while (a.firstChild) a.parentNode.insertBefore(a.firstChild, a);
      a.remove();
      sync();
    }
    setLink(null);
  };

  useEffect(() => {
    if (!link) return;
    const close = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (wrap.current?.querySelector("[data-link-box]")?.contains(t)) return;
      if (linkAt(t)) return; // clicking another link re-opens the box for it
      setLink(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  return (
    <div ref={wrap} className={clsx("relative flex flex-col", className)}>
      <input ref={hidden} type="hidden" name={name} />
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline
        data-placeholder={placeholder}
        data-empty={!initialHtml || undefined}
        onInput={sync}
        onBlur={sync}
        onClick={(e) => {
          const a = linkAt(e.target);
          if (a) {
            e.preventDefault();
            editAnchor(a);
          }
        }}
        onContextMenu={(e) => {
          const a = linkAt(e.target);
          if (a) {
            e.preventDefault();
            editAnchor(a);
          }
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && ["b", "i", "u"].includes(e.key.toLowerCase())) {
            e.preventDefault();
            cmd({ b: "bold", i: "italic", u: "underline" }[e.key.toLowerCase()]!);
          }
        }}
        style={{ minHeight }}
        className="rich-text relative flex-1 overflow-y-auto px-1 py-2 text-sm outline-none"
      />
      {footer}
      {toolbar === "basic" && <div className="flex flex-wrap items-center gap-0.5 border-t border-slate-100 pt-2 text-slate-600">
        <ToolButton label="Bold" onClick={() => cmd("bold")}><b>B</b></ToolButton>
        <ToolButton label="Italic" onClick={() => cmd("italic")}><i className="font-serif">I</i></ToolButton>
        <ToolButton label="Underline" onClick={() => cmd("underline")}><u>U</u></ToolButton>
        <ToolButton label="Strikethrough" onClick={() => cmd("strikeThrough")}><s>S</s></ToolButton>
        <ToolButton label="Clear formatting" onClick={() => cmd("removeFormat")}>
          <span className="text-xs">T<sub>x</sub></span>
        </ToolButton>
        <span className="mx-1 h-4 w-px bg-slate-200" />
        <ToolButton label="Bulleted list" onClick={() => cmd("insertUnorderedList")}>•≡</ToolButton>
        <ToolButton label="Numbered list" onClick={() => cmd("insertOrderedList")}>1≡</ToolButton>
        <ToolButton label="Insert or edit link" onClick={openLinkBox}>
          🔗
        </ToolButton>
      </div>}
      {link && (
        <LinkBox
          link={link}
          onChange={(patch) => setLink({ ...link, ...patch })}
          onApply={applyLink}
          onRemove={removeLink}
          onClose={() => setLink(null)}
        />
      )}
    </div>
  );
}

type LinkEdit = {
  anchor: HTMLAnchorElement | null;
  range: Range | null;
  url: string;
  text: string;
  showText: boolean;
  top: number;
  left: number;
};

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The small "Edit link" box under a link: address, words shown, Update / Remove link / Open. */
function LinkBox({
  link,
  onChange,
  onApply,
  onRemove,
  onClose,
}: {
  link: LinkEdit;
  onChange: (patch: Partial<LinkEdit>) => void;
  onApply: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const editing = !!link.anchor;
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onApply();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };
  const href = /^(https?:|mailto:|tel:)/i.test(link.url.trim()) ? link.url.trim() : null;
  return (
    <div
      data-link-box
      role="dialog"
      aria-label={editing ? "Edit link" : "Add link"}
      style={{ top: link.top, left: link.left }}
      className="absolute z-50 w-80 max-w-full space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-lg"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{editing ? "Edit link" : "Add link"}</span>
        <button type="button" onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-600">✕</button>
      </div>
      <label className="block">
        <span className="text-xs text-slate-500">Link address</span>
        <input
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          value={link.url}
          onChange={(e) => onChange({ url: e.target.value })}
          onKeyDown={keys}
          placeholder="https://…"
          inputMode="url"
          className="input mt-0.5"
        />
      </label>
      {link.showText && (
        <label className="block">
          <span className="text-xs text-slate-500">Text to show</span>
          <input value={link.text} onChange={(e) => onChange({ text: e.target.value })} onKeyDown={keys} placeholder="e.g. Book a call" className="input mt-0.5" />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" onClick={onApply} className="btn-primary rounded-full px-4 py-1 text-sm">
          {editing ? "Update" : "Add link"}
        </button>
        {editing && (
          <button type="button" onClick={onRemove} className="rounded-full border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-50">
            Remove link
          </button>
        )}
        {href && (
          <a href={href} target="_blank" rel="noreferrer" className="ml-auto text-xs text-brand-700 underline">
            Open ↗
          </a>
        )}
      </div>
    </div>
  );
}

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-sm hover:bg-slate-100"
    >
      {children}
    </button>
  );
}

/** Read-only display of sanitized HTML stored on an activity. */
export function RichHtml({ html, className }: { html: string; className?: string }) {
  return <div className={clsx("rich-text break-words", className)} dangerouslySetInnerHTML={{ __html: html }} />;
}

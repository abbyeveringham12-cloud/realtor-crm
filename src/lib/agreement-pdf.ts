import { APP_TIME_ZONE } from "@/lib/format";
import { brand } from "@brand";
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from "pdf-lib";

/**
 * Turns an agreement (sanitized HTML from the CRM editor) into a PDF: the text, a signature page,
 * and, once signed, a signing certificate with the audit trail. Uses the built-in Helvetica fonts so
 * nothing needs to be bundled with the Netlify function.
 */

type Run = { text: string; bold: boolean; italic: boolean; underline: boolean; href?: string };
type Block = { kind: "p" | "h1" | "h2" | "h3" | "li"; prefix?: string; indent: number; align: "left" | "center" | "right"; runs: Run[] };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", bull: "•" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const cp = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/** Split the editor's HTML into paragraphs, headings and list items with bold/italic/underline runs. */
export function htmlToBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  const fmt = { b: 0, i: 0, u: 0 };
  let href: string | undefined;
  const lists: { ordered: boolean; n: number }[] = [];
  let cur: Block | null = null;
  let pendingKind: Block["kind"] = "p";
  let pendingAlign: Block["align"] = "left";
  let pendingPrefix: string | undefined;

  const flush = () => {
    if (cur && cur.runs.some((r) => r.text.trim())) {
      // Trim leading/trailing whitespace of the block.
      cur.runs[0].text = cur.runs[0].text.replace(/^\s+/, "");
      const last = cur.runs[cur.runs.length - 1];
      last.text = last.text.replace(/\s+$/, "");
      blocks.push(cur);
    }
    cur = null;
  };
  const open = (kind: Block["kind"], align: Block["align"] = "left", prefix?: string) => {
    flush();
    pendingKind = kind;
    pendingAlign = align;
    pendingPrefix = prefix;
  };
  const addText = (text: string) => {
    if (!cur) {
      if (!text.trim()) return;
      cur = { kind: pendingKind, align: pendingAlign, prefix: pendingPrefix, indent: lists.length, runs: [] };
      pendingPrefix = undefined;
    }
    cur.runs.push({ text, bold: fmt.b > 0 || cur.kind.startsWith("h"), italic: fmt.i > 0, underline: fmt.u > 0 || !!href, href });
  };
  const alignOf = (attrs: string): Block["align"] => {
    const m = /text-align:\s*(left|right|center|justify)/i.exec(attrs);
    return m && m[1] !== "justify" ? (m[1].toLowerCase() as Block["align"]) : "left";
  };

  const re = /<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) {
      addText(decode(m[4]).replace(/\s+/g, " "));
      continue;
    }
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    const attrs = m[3] ?? "";
    switch (tag) {
      case "b":
      case "strong":
        fmt.b += closing ? -1 : 1;
        break;
      case "i":
      case "em":
        fmt.i += closing ? -1 : 1;
        break;
      case "u":
        fmt.u += closing ? -1 : 1;
        break;
      case "a":
        href = closing ? undefined : /href="([^"]*)"/i.exec(attrs)?.[1];
        break;
      case "br":
        // A line break inside a paragraph starts a new line in the same style.
        if (cur) {
          const { kind, align, indent } = cur as Block;
          flush();
          pendingKind = kind === "li" ? "p" : kind;
          pendingAlign = align;
          cur = null;
          void indent;
        }
        break;
      case "p":
      case "div":
      case "blockquote":
        if (closing) flush();
        else open("p", alignOf(attrs));
        break;
      case "h1":
      case "h2":
      case "h3":
        if (closing) flush();
        else open(tag, tag === "h1" ? "center" : alignOf(attrs));
        break;
      case "ul":
      case "ol":
        flush();
        if (closing) lists.pop();
        else lists.push({ ordered: tag === "ol", n: 0 });
        break;
      case "li": {
        if (closing) {
          flush();
          break;
        }
        const l = lists[lists.length - 1];
        if (l) l.n += 1;
        open("li", "left", l?.ordered ? `${l.n}.` : "•");
        break;
      }
    }
    for (const k of ["b", "i", "u"] as const) fmt[k] = Math.max(0, fmt[k]);
  }
  flush();
  return blocks;
}

const PAGE = { w: 612, h: 792 }; // US Letter
const MARGIN = { x: 64, top: 72, bottom: 64 };
/** "#1e3a8a" -> pdf-lib colour. */
const hex = (h: string) => {
  const n = parseInt(h.replace("#", "").padEnd(6, "0").slice(0, 6), 16) || 0;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
const NAVY = hex(brand.colors.dark);
const TEAL = hex(brand.colors.primary);
const SKY = hex(brand.colors.light);
const PINK = hex(brand.colors.accent);
const GREY = rgb(0.38, 0.4, 0.45);
const INK = rgb(0.1, 0.12, 0.16);

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont };

/** Helvetica can only draw Windows-1252 characters; swap anything else for a close match or "?". */
function encodable(font: PDFFont, text: string) {
  let out = "";
  for (const ch of text) {
    const swapped = ch === " " ? " " : ch === "‑" ? "-" : ch === "−" ? "-" : ch;
    try {
      font.encodeText(swapped);
      out += swapped;
    } catch {
      out += "?";
    }
  }
  return out;
}

export type SignatureForPdf = {
  role: string;
  name: string;
  email?: string | null;
  /** PNG data URL of the drawn or typed signature. */
  image?: string | null;
  /** Shown instead of an image (e.g. the company's signature applied by the sender). */
  typed?: string | null;
  signedAt?: Date | null;
  company?: string;
  title?: string;
};

export type AuditForPdf = {
  reference: string;
  title: string;
  contentHash: string;
  sentBy: string;
  sentAt: Date;
  completedAt: Date | null;
  signers: { name: string; email: string; ip: string | null; userAgent: string | null; viewedAt: Date | null; signedAt: Date | null; method: string | null }[];
  events: { at: Date; event: string; who: string | null; ip: string | null; detail: string | null }[];
};

export const mt = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true, timeZoneName: "short" }).format(d);

class Writer {
  page!: PDFPage;
  y = 0;
  pages: PDFPage[] = [];
  constructor(
    readonly doc: PDFDocument,
    readonly fonts: Fonts,
    readonly footer: string,
  ) {}

  newPage() {
    this.page = this.doc.addPage([PAGE.w, PAGE.h]);
    this.pages.push(this.page);
    // Brand bar and wordmark.
    this.page.drawRectangle({ x: 0, y: PAGE.h - 8, width: PAGE.w, height: 8, color: NAVY });
    this.page.drawRectangle({ x: 0, y: PAGE.h - 11, width: PAGE.w, height: 3, color: SKY });
    this.page.drawText(encodable(this.fonts.bold, brand.headerText || brand.name), { x: MARGIN.x, y: PAGE.h - 36, size: 10, font: this.fonts.bold, color: NAVY });
    this.y = PAGE.h - MARGIN.top;
  }

  ensure(h: number) {
    if (!this.page || this.y - h < MARGIN.bottom) this.newPage();
  }

  font(r: { bold: boolean; italic: boolean }) {
    return r.bold && r.italic ? this.fonts.boldItalic : r.bold ? this.fonts.bold : r.italic ? this.fonts.italic : this.fonts.regular;
  }

  /** Lay out runs with word wrap. */
  paragraph(runs: Run[], o: { size: number; x?: number; width?: number; align?: Block["align"]; color?: ReturnType<typeof rgb>; lineGap?: number; prefix?: string }) {
    const x0 = o.x ?? MARGIN.x;
    const width = o.width ?? PAGE.w - MARGIN.x - x0;
    const lh = o.size * (o.lineGap ?? 1.38);
    // Words keep their style; spaces are their own tokens so styled spans join correctly.
    type Tok = { text: string; run: Run; w: number; space: boolean };
    const toks: Tok[] = [];
    for (const run of runs) {
      const f = this.font(run);
      for (const part of run.text.split(/(\s+)/)) {
        if (!part) continue;
        const space = /^\s+$/.test(part);
        const text = space ? " " : encodable(f, part);
        toks.push({ text, run, w: f.widthOfTextAtSize(text, o.size), space });
      }
    }
    const lines: Tok[][] = [];
    let line: Tok[] = [];
    let lw = 0;
    for (const t of toks) {
      if (t.space && line.length === 0) continue;
      if (!t.space && lw + t.w > width && line.length) {
        while (line.length && line[line.length - 1].space) lw -= line.pop()!.w;
        lines.push(line);
        line = [];
        lw = 0;
      }
      // A single word longer than the line: break it by characters.
      if (!t.space && t.w > width) {
        const f = this.font(t.run);
        let chunk = "";
        for (const ch of t.text) {
          if (f.widthOfTextAtSize(chunk + ch, o.size) > width && chunk) {
            lines.push([{ ...t, text: chunk, w: f.widthOfTextAtSize(chunk, o.size) }]);
            chunk = "";
          }
          chunk += ch;
        }
        line = [{ ...t, text: chunk, w: f.widthOfTextAtSize(chunk, o.size) }];
        lw = line[0].w;
        continue;
      }
      line.push(t);
      lw += t.w;
    }
    while (line.length && line[line.length - 1].space) line.pop();
    if (line.length) lines.push(line);

    lines.forEach((ln, i) => {
      this.ensure(lh);
      const total = ln.reduce((n, t) => n + t.w, 0);
      let x = o.align === "center" ? x0 + (width - total) / 2 : o.align === "right" ? x0 + width - total : x0;
      const baseline = this.y - o.size;
      if (i === 0 && o.prefix) {
        const pw = this.fonts.regular.widthOfTextAtSize(o.prefix, o.size);
        this.page.drawText(o.prefix, { x: x0 - pw - 6, y: baseline, size: o.size, font: this.fonts.regular, color: o.color ?? INK });
      }
      for (const t of ln) {
        const f = this.font(t.run);
        const color = t.run.href ? TEAL : (o.color ?? INK);
        this.page.drawText(t.text, { x, y: baseline, size: o.size, font: f, color });
        if (t.run.underline && !(t.space && (t === ln[0] || t === ln[ln.length - 1]))) {
          this.page.drawLine({ start: { x, y: baseline - 1.5 }, end: { x: x + t.w, y: baseline - 1.5 }, thickness: 0.6, color });
        }
        x += t.w;
      }
      this.y -= lh;
    });
  }

  text(text: string, o: { size: number; bold?: boolean; italic?: boolean; x?: number; width?: number; align?: Block["align"]; color?: ReturnType<typeof rgb> }) {
    this.paragraph([{ text, bold: !!o.bold, italic: !!o.italic, underline: false }], o);
  }

  gap(h: number) {
    this.y -= h;
  }

  stampFooters() {
    const n = this.pages.length;
    this.pages.forEach((p, i) => {
      p.drawLine({ start: { x: MARGIN.x, y: 40 }, end: { x: PAGE.w - MARGIN.x, y: 40 }, thickness: 0.5, color: SKY });
      p.drawText(encodable(this.fonts.regular, this.footer), { x: MARGIN.x, y: 28, size: 7.5, font: this.fonts.regular, color: GREY });
      const label = `Page ${i + 1} of ${n}`;
      p.drawText(label, { x: PAGE.w - MARGIN.x - this.fonts.regular.widthOfTextAtSize(label, 7.5), y: 28, size: 7.5, font: this.fonts.regular, color: GREY });
    });
  }
}

const SIZES = { h1: 17, h2: 11.5, h3: 10.5, p: 9.8, li: 9.8 } as const;

export async function renderAgreementPdf(input: {
  reference: string;
  title: string;
  bodyHtml: string;
  signatures: SignatureForPdf[];
  audit?: AuditForPdf | null;
}) {
  const doc = await PDFDocument.create();
  doc.setTitle(`${input.title} (${input.reference})`);
  doc.setAuthor(brand.legalName);
  doc.setCreator(brand.appName);
  doc.setProducer(`${brand.appName} e-signature`);
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  const w = new Writer(doc, fonts, `${input.title} · ${input.reference}${input.audit ? ` · Document SHA-256 ${input.audit.contentHash.slice(0, 16)}…` : ""}`);
  w.newPage();

  for (const b of htmlToBlocks(input.bodyHtml)) {
    const size = SIZES[b.kind];
    if (b.kind === "h1") w.gap(4);
    if (b.kind === "h2" || b.kind === "h3") {
      w.ensure(size * 4); // keep a heading with the text after it
      w.gap(6);
    }
    const indent = b.kind === "li" ? 18 + (b.indent - 1) * 16 : 0;
    w.paragraph(b.runs, { size, x: MARGIN.x + indent, align: b.align, prefix: b.prefix, color: b.kind.startsWith("h") ? NAVY : INK });
    w.gap(b.kind === "h1" ? 10 : b.kind.startsWith("h") ? 3 : 5);
  }

  // Signature section, kept together on one page.
  w.ensure(40 + Math.ceil(input.signatures.length / 2) * 132);
  w.gap(14);
  w.text("IN WITNESS WHEREOF the Parties have signed this Agreement electronically on the dates shown below.", { size: SIZES.p, bold: true });
  w.gap(10);
  const colW = (PAGE.w - MARGIN.x * 2 - 24) / 2;
  const sigs = input.signatures;
  for (let i = 0; i < sigs.length; i += 2) {
    w.ensure(132);
    const top = w.y;
    let lowest = top;
    for (const [j, s] of sigs.slice(i, i + 2).entries()) {
      const x = MARGIN.x + j * (colW + 24);
      w.y = top;
      w.text(s.role.toUpperCase(), { size: 8, bold: true, x, width: colW, color: TEAL });
      if (s.company) w.text(s.company, { size: 9.5, bold: true, x, width: colW });
      const boxTop = w.y - 4;
      const boxH = 52;
      if (s.image) {
        try {
          const png = await doc.embedPng(Buffer.from(s.image.replace(/^data:image\/png;base64,/, ""), "base64"));
          const scale = Math.min((colW - 8) / png.width, boxH / png.height);
          w.page.drawImage(png, { x: x + 2, y: boxTop - boxH + (boxH - png.height * scale) / 2, width: png.width * scale, height: png.height * scale });
        } catch {
          /* unreadable image: leave the line blank */
        }
      } else if (s.typed) {
        w.page.drawText(encodable(fonts.boldItalic, s.typed), { x: x + 4, y: boxTop - boxH + 16, size: 20, font: fonts.boldItalic, color: NAVY });
      }
      w.y = boxTop - boxH - 2;
      w.page.drawLine({ start: { x, y: w.y }, end: { x: x + colW, y: w.y }, thickness: 0.8, color: s.signedAt ? NAVY : GREY });
      w.gap(4);
      w.text(s.title ? `Per: ${s.name}, ${s.title}` : s.name, { size: 9, x, width: colW });
      if (s.email) w.text(s.email, { size: 8, x, width: colW, color: GREY });
      w.text(s.signedAt ? `Signed electronically ${mt(s.signedAt)}` : "Not signed yet", { size: 8, x, width: colW, color: s.signedAt ? GREY : PINK });
      lowest = Math.min(lowest, w.y);
    }
    w.y = lowest - 14;
  }

  if (input.audit) {
    const a = input.audit;
    w.newPage();
    w.text("Signing certificate", { size: 17, bold: true, color: NAVY });
    w.gap(4);
    w.text("This certificate is part of the agreement. It records who signed, when, and from where.", { size: 9, color: GREY });
    w.gap(10);
    const row = (label: string, value: string) => {
      const top = w.y;
      w.text(label, { size: 8.5, bold: true, width: 130, color: GREY });
      const after = w.y;
      w.y = top;
      w.text(value, { size: 8.5, x: MARGIN.x + 140 });
      w.y = Math.min(after, w.y) - 2;
    };
    row("Agreement", a.title);
    row("Reference", a.reference);
    row("Document SHA-256", a.contentHash);
    row("Sent by", `${a.sentBy} on ${mt(a.sentAt)}`);
    row("Status", a.completedAt ? `Completed ${mt(a.completedAt)}` : "In progress");
    w.gap(10);
    w.text("Signers", { size: 11.5, bold: true, color: NAVY });
    w.gap(4);
    for (const s of a.signers) {
      w.ensure(80);
      w.page.drawRectangle({ x: MARGIN.x, y: w.y - 2, width: 3, height: -62, color: SKY });
      const x = MARGIN.x + 12;
      w.text(`${s.name} <${s.email}>`, { size: 9.5, bold: true, x });
      w.text(`Viewed: ${s.viewedAt ? mt(s.viewedAt) : "—"}  ·  Signed: ${s.signedAt ? mt(s.signedAt) : "—"}`, { size: 8.5, x });
      w.text(`Signature: ${s.method ?? "—"}  ·  IP address: ${s.ip ?? "—"}`, { size: 8.5, x });
      w.text(`Device: ${(s.userAgent ?? "—").slice(0, 160)}`, { size: 7.5, x, color: GREY });
      w.text("Agreed to do business electronically and to use an electronic signature.", { size: 7.5, x, color: GREY });
      w.gap(8);
    }
    w.gap(4);
    w.text("Audit trail", { size: 11.5, bold: true, color: NAVY });
    w.gap(4);
    for (const e of a.events) {
      w.ensure(14);
      const top = w.y;
      w.text(mt(e.at), { size: 8, width: 150, color: GREY });
      const y1 = w.y;
      w.y = top;
      w.text(`${e.event}${e.who ? ` · ${e.who}` : ""}${e.ip ? ` · IP ${e.ip}` : ""}${e.detail ? ` · ${e.detail}` : ""}`, { size: 8, x: MARGIN.x + 160 });
      w.y = Math.min(y1, w.y) - 1;
    }
    w.gap(12);
    w.text(
      `Signed with ${brand.appName}. Each signer received a private link by email; opening it, consenting to sign electronically and applying a signature were recorded with the time, IP address and browser shown above. The document fingerprint (SHA-256) identifies the exact text that was signed.`,
      { size: 7.5, color: GREY },
    );
  }

  w.stampFooters();
  return Buffer.from(await doc.save());
}

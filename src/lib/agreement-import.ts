import "server-only";
import { DOMParser } from "@xmldom/xmldom";
import JSZip from "jszip";
import { cleanHtml } from "@/lib/html";

/**
 * Turn an uploaded Word (.docx) or PDF agreement into template HTML: headings, paragraphs, bold /
 * italic / underline, links and Word's automatic numbering written out as text ("5.", "(a)", "(ii)"),
 * so clause numbers match the original. Everything from "IN WITNESS WHEREOF" on (the signature
 * table) is left out, because the CRM adds the signature lines itself.
 */
export async function agreementFileToHtml(file: { name: string; type: string; data: Buffer }): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".docx") || file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return docxToHtml(file.data);
  if (name.endsWith(".pdf") || file.type === "application/pdf") return pdfToHtml(file.data);
  throw new Error("Upload a Word (.docx) or PDF file. For an old .doc file, save it as .docx in Word first.");
}

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const kids = (el: Element, local: string) => Array.from(el.childNodes as NodeListOf<ChildNode>).filter((n): n is Element => n.nodeType === 1 && (n as Element).localName === local);
const kid = (el: Element | null | undefined, local: string) => (el ? (kids(el, local)[0] ?? null) : null);
const val = (el: Element | null | undefined) => el?.getAttributeNS(W, "val") || el?.getAttribute("w:val") || null;
/** A w:b / w:i / w:u style toggle: present and not switched off. */
const on = (el: Element | null) => !!el && !["0", "false", "none"].includes(val(el) ?? "");

type Level = { fmt: string; text: string; start: number };
type Numbering = { levels: Map<string, Map<number, Level>>; nums: Map<string, { abstractId: string; starts: Map<number, number> }> };

function readNumbering(xml: string | null): Numbering {
  const levels = new Map<string, Map<number, Level>>();
  const nums = new Map<string, { abstractId: string; starts: Map<number, number> }>();
  if (!xml) return { levels, nums };
  const doc = new DOMParser().parseFromString(xml, "text/xml").documentElement!;
  for (const a of kids(doc as unknown as Element, "abstractNum")) {
    const m = new Map<number, Level>();
    for (const l of kids(a, "lvl")) {
      m.set(Number(l.getAttributeNS(W, "ilvl") ?? 0), { fmt: val(kid(l, "numFmt")) ?? "decimal", text: val(kid(l, "lvlText")) ?? "%1.", start: Number(val(kid(l, "start")) ?? 1) });
    }
    levels.set(a.getAttributeNS(W, "abstractNumId") ?? "", m);
  }
  for (const n of kids(doc as unknown as Element, "num")) {
    const starts = new Map<number, number>();
    for (const o of kids(n, "lvlOverride")) {
      const s = val(kid(o, "startOverride"));
      if (s) starts.set(Number(o.getAttributeNS(W, "ilvl") ?? 0), Number(s));
    }
    nums.set(n.getAttributeNS(W, "numId") ?? "", { abstractId: val(kid(n, "abstractNumId")) ?? "", starts });
  }
  return { levels, nums };
}

const ROMAN: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
function roman(n: number) {
  let out = "";
  for (const [v, s] of ROMAN) while (n >= v) (out += s), (n -= v);
  return out;
}
function letters(n: number) {
  let out = "";
  while (n > 0) (out = String.fromCharCode(97 + ((n - 1) % 26)) + out), (n = Math.floor((n - 1) / 26));
  return out;
}
function formatNumber(n: number, fmt: string) {
  switch (fmt) {
    case "lowerLetter": return letters(n);
    case "upperLetter": return letters(n).toUpperCase();
    case "lowerRoman": return roman(n);
    case "upperRoman": return roman(n).toUpperCase();
    case "bullet": return "•";
    case "none": return "";
    default: return String(n);
  }
}

async function docxToHtml(data: Buffer) {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new Error("That file couldn't be opened as a Word document.");
  }
  const docXml = await zip.file("word/document.xml")?.async("string");
  if (!docXml) throw new Error("That file couldn't be opened as a Word document.");
  const numbering = readNumbering((await zip.file("word/numbering.xml")?.async("string")) ?? null);
  const relsXml = (await zip.file("word/_rels/document.xml.rels")?.async("string")) ?? "";
  const links = new Map([...relsXml.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/Id="([^"]+)"/.exec(m[0])?.[1] ?? "", /Target="([^"]+)"/.exec(m[0])?.[1] ?? ""]));

  const body = kid(new DOMParser().parseFromString(docXml, "text/xml").documentElement as unknown as Element, "body");
  if (!body) return "";

  // Paragraphs in reading order, including those inside table cells.
  const paras: Element[] = [];
  const walk = (el: Element) => {
    for (const c of Array.from(el.childNodes as NodeListOf<ChildNode>)) {
      if (c.nodeType !== 1) continue;
      const e = c as Element;
      if (e.localName === "p") paras.push(e);
      else if (["tbl", "tr", "tc", "sdt", "sdtContent"].includes(e.localName ?? "")) walk(e);
    }
  };
  walk(body);

  const counters = new Map<string, number[]>(); // per abstract list: the count at each level
  const usedOverride = new Set<string>();
  const out: string[] = [];

  for (const p of paras) {
    const pPr = kid(p, "pPr");
    const style = val(kid(pPr, "pStyle")) ?? "";
    const jc = val(kid(pPr, "jc"));
    const align = jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : null;

    // The runs: text with bold / italic / underline, tabs and line breaks, and links.
    let html = "";
    let text = "";
    let allBold = true;
    const run = (r: Element, href?: string) => {
      const rPr = kid(r, "rPr");
      let t = "";
      for (const c of Array.from(r.childNodes as NodeListOf<ChildNode>)) {
        if (c.nodeType !== 1) continue;
        const e = c as Element;
        if (e.localName === "t") t += esc((e.textContent ?? "").replace(/\t/g, " "));
        else if (e.localName === "tab") t += " ";
        else if (e.localName === "br" || e.localName === "cr") t += "<br>";
      }
      if (!t) return;
      const plain = t.replace(/<br>/g, "\n");
      text += plain;
      const bold = on(kid(rPr, "b"));
      if (plain.trim() && !bold) allBold = false;
      if (bold) t = `<b>${t}</b>`;
      if (on(kid(rPr, "i"))) t = `<i>${t}</i>`;
      if (on(kid(rPr, "u"))) t = `<u>${t}</u>`;
      html += href ? `<a href="${esc(href)}">${t}</a>` : t;
    };
    for (const c of Array.from(p.childNodes as NodeListOf<ChildNode>)) {
      if (c.nodeType !== 1) continue;
      const e = c as Element;
      if (e.localName === "r") run(e);
      else if (e.localName === "hyperlink") {
        const id = e.getAttributeNS(R, "id") ?? e.getAttribute("r:id") ?? "";
        const href = links.get(id);
        for (const r of kids(e, "r")) run(r, href && /^(https?:|mailto:)/.test(href) ? href : undefined);
      } else if (e.localName === "ins" || e.localName === "smartTag") for (const r of kids(e, "r")) run(r);
    }

    if (/^\s*IN WITNESS WHEREOF/i.test(text)) break; // the CRM adds the signature block

    // Word's automatic numbering, written out.
    const numPr = kid(pPr, "numPr");
    const numId = val(kid(numPr, "numId"));
    let prefix = "";
    if (numId && numId !== "0") {
      const ilvl = Number(val(kid(numPr, "ilvl")) ?? 0);
      const num = numbering.nums.get(numId);
      const lvls = num ? numbering.levels.get(num.abstractId) : undefined;
      const lv = lvls ?? new Map<number, Level>();
      const lvl = lvls?.get(ilvl);
      if (num && lvl) {
        const key = num.abstractId;
        const c = counters.get(key) ?? [];
        const overrideKey = `${numId}:${ilvl}`;
        if (num.starts.has(ilvl) && !usedOverride.has(overrideKey)) {
          usedOverride.add(overrideKey);
          c[ilvl] = num.starts.get(ilvl)!;
        } else c[ilvl] = c[ilvl] === undefined ? (lvl.start ?? 1) : c[ilvl] + 1;
        c.length = ilvl + 1; // deeper levels start over
        counters.set(key, c);
        prefix = lvl.text.replace(/%(\d)/g, (_, k: string) => {
          const i = Number(k) - 1;
          return formatNumber(c[i] ?? lv.get(i)?.start ?? 1, lv.get(i)?.fmt ?? "decimal");
        });
        if (lvl.fmt === "bullet") prefix = "•";
      }
    }

    const trimmed = text.trim();
    if (!trimmed) continue;
    if (prefix) html = `${esc(prefix)} ${html.replace(/^\s+/, "")}`;
    const heading = /^(Title|Heading1)$/i.test(style) ? "h1" : /^Heading[2-3]$/i.test(style) ? "h2" : !prefix && allBold && trimmed.length <= 80 && !/[.:;)]$/.test(trimmed) && !/^[-–(]/.test(trimmed) && !trimmed.includes("\n") && !/_{3,}/.test(trimmed) ? "h2" : null;
    if (heading) {
      const plain = html.replace(/<\/?b>/g, "");
      out.push(`<${heading}${align ? ` style="text-align: ${align}"` : ""}>${plain}</${heading}>`);
    } else out.push(`<p${align ? ` style="text-align: ${align}"` : ""}>${html.trim()}</p>`);
  }

  // The first heading is the document title.
  const i = out.findIndex((h) => h.startsWith("<h"));
  if (i >= 0 && i < 3) out[i] = out[i].replace(/^<h2( style="[^"]*")?>/, '<h1 style="text-align: center">').replace(/<\/h2>$/, "</h1>");
  return cleanHtml(out.join("\n")) ?? "";
}

async function pdfToHtml(data: Buffer) {
  const { extractText, getDocumentProxy } = await import("unpdf");
  let pages: string[];
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    pages = (await extractText(pdf, { mergePages: false })).text as string[];
  } catch {
    throw new Error("That PDF couldn't be read.");
  }
  const lines = pages.join("\n").split(/\n/).map((l) => l.replace(/\s+/g, " ").trim());
  const paras: string[] = [];
  for (const line of lines) {
    if (/^\s*IN WITNESS WHEREOF/i.test(line)) break;
    if (!line || /^(page )?\d+( of \d+)?$/i.test(line)) continue;
    const last = paras[paras.length - 1];
    // A line that carries on the sentence before it (starts in lower case) joins that paragraph.
    if (last && /^[a-z(,;]/.test(line) && !/[.:;]$/.test(last)) paras[paras.length - 1] = `${last} ${line}`;
    else paras.push(line);
  }
  if (!paras.join("").trim()) throw new Error("No text found in that PDF. If it's a scanned image, upload the Word version instead.");
  return cleanHtml(paras.map((p, i) => (i === 0 ? `<h1 style="text-align: center">${esc(p)}</h1>` : `<p>${esc(p)}</p>`)).join("\n")) ?? "";
}

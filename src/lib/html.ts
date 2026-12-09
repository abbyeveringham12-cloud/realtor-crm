import sanitizeHtml from "sanitize-html";

/** Allowlist for rich text written in the CRM's editors (task notes, notes, emails). */
export function cleanHtml(html: string | null | undefined): string | null {
  if (!html) return null;
  const out = sanitizeHtml(html, {
    allowedTags: ["p", "div", "br", "b", "strong", "i", "em", "u", "s", "a", "ul", "ol", "li", "blockquote", "span", "h1", "h2", "h3", "img"],
    allowedAttributes: { a: ["href", "target", "rel"], img: ["src", "alt", "width", "height"], span: ["style"], div: ["style"], p: ["style"] },
    allowedStyles: { "*": { "text-align": [/^(left|right|center|justify)$/], "font-weight": [/^\w+$/] } },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["https", "data"] },
    transformTags: { a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noreferrer" }) },
  }).trim();
  return htmlToText(out) || out.includes("<img") ? out : null; // empty editor (just <br>) -> null
}

// Inline CSS values allowed in email HTML: anything without url(), expression() or markup characters.
const SAFE_CSS = /^(?!.*(url\s*\(|expression|javascript:|@import))[^<>{};"\\]*$/i;
const EMAIL_STYLE_PROPS = [
  "color", "background", "background-color", "font", "font-family", "font-size", "font-weight", "font-style",
  "line-height", "letter-spacing", "text-align", "text-decoration", "text-transform", "vertical-align", "white-space",
  "width", "height", "max-width", "min-width", "max-height", "display",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border", "border-top", "border-right", "border-bottom", "border-left", "border-color", "border-width", "border-style",
  "border-radius", "border-collapse", "border-spacing", "float", "object-fit",
];

/**
 * Allowlist for email HTML (signatures and email bodies). Keeps the table layouts and inline styles that
 * Gmail signatures rely on, while still dropping scripts, event handlers and CSS that can load or run things.
 */
export function cleanEmailHtml(html: string | null | undefined): string | null {
  if (!html) return null;
  const attrs = ["style", "align", "valign", "width", "height", "bgcolor", "dir", "border", "cellpadding", "cellspacing", "colspan", "rowspan"];
  const out = sanitizeHtml(html, {
    allowedTags: [
      "p", "div", "br", "hr", "b", "strong", "i", "em", "u", "s", "a", "ul", "ol", "li", "blockquote", "span", "font", "small", "big", "sub", "sup",
      "h1", "h2", "h3", "h4", "img", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "colgroup", "col", "center",
    ],
    allowedAttributes: {
      "*": attrs,
      a: [...attrs, "href", "target", "rel"],
      img: [...attrs, "src", "alt", "title"],
      font: [...attrs, "color", "face", "size"],
    },
    allowedStyles: { "*": Object.fromEntries(EMAIL_STYLE_PROPS.map((p) => [p, [SAFE_CSS]])) },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["https", "http", "data", "cid"] },
    transformTags: { a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noreferrer" }) },
  }).trim();
  return htmlToText(out) || out.includes("<img") ? out : null;
}

/** Plain-text version for search, previews and the text/plain part of emails. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  return sanitizeHtml(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• "),
    { allowedTags: [], allowedAttributes: {} },
  )
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

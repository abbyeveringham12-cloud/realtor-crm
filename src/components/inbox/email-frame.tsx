"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Shows an email exactly as it was sent, in a sandboxed frame: no scripts, no forms, links open in a
 * new tab, and the email's own styles can't leak into the CRM. The frame grows to fit the email.
 */
export function EmailFrame({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(80);
  const doc = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data: 'self'; style-src 'unsafe-inline' https:; font-src https: data:; media-src https:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<base target="_blank">
<style>html,body{margin:0;padding:0}body{font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.45;color:#222;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}blockquote{margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex}pre{white-space:pre-wrap}</style>
</head><body>${html}</body></html>`;

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let ro: ResizeObserver | null = null;
    const fit = () => {
      const d = frame.contentDocument;
      if (!d?.documentElement) return;
      setHeight(Math.max(40, d.documentElement.scrollHeight));
    };
    const onLoad = () => {
      fit();
      const d = frame.contentDocument;
      if (d?.body && typeof ResizeObserver !== "undefined") {
        ro = new ResizeObserver(fit);
        ro.observe(d.body);
      }
      // Pictures load after the text; fit again as they come in.
      d?.querySelectorAll("img").forEach((img) => img.addEventListener("load", fit));
    };
    frame.addEventListener("load", onLoad);
    if (frame.contentDocument?.readyState === "complete" && frame.contentDocument.body?.childNodes.length) onLoad();
    return () => {
      frame.removeEventListener("load", onLoad);
      ro?.disconnect();
    };
  }, [html]);

  return (
    <iframe
      ref={ref}
      title="Email"
      srcDoc={doc}
      // allow-same-origin without allow-scripts: the CRM can measure the email, the email can't run anything.
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      className="block w-full border-0"
      style={{ height }}
    />
  );
}

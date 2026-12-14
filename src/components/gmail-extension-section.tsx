"use client";

import { useState, useTransition } from "react";
import { newExtensionKey, removeExtensionKey } from "@/lib/extension-actions";

/** Settings > Gmail: the Gmail tracker Chrome extension (download, install steps, key). */
export function GmailExtensionSection({ hasKey, crmUrl }: { hasKey: boolean; crmUrl: string }) {
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  return (
    <section className="card space-y-3 p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold">Track emails sent from Gmail</h2>
          <p className="text-sm text-slate-600">
            A Chrome extension adds open and click tracking to emails you send from Gmail itself, when a recipient is a contact. Opens and clicks show on
            the contact&apos;s timeline like emails sent from the CRM. Works in Chrome on a computer, not the Gmail phone app.
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${hasKey ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-600"}`}>
          {hasKey ? "Key made" : "Not set up"}
        </span>
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
        <li>
          <a href="/gmail-tracker.zip" download className="font-medium text-brand-700 underline">Download the extension</a> and unzip it.
        </li>
        <li>
          In Chrome, open <code>chrome://extensions</code>, turn on <b>Developer mode</b> (top right), click <b>Load unpacked</b> and pick the unzipped
          folder.
        </li>
        <li>Click the extension&apos;s icon (puzzle piece, then the CRM icon), paste the CRM address and the key below, and Save.</li>
        <li>Reload Gmail. Sent emails to contacts now show a small &quot;Tracked&quot; note.</li>
      </ol>
      <p className="text-sm text-slate-600">
        CRM address: <code>{crmUrl}</code>
      </p>
      {key ? (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">{key}</code>
            <button
              type="button"
              className="btn-primary shrink-0 rounded-full px-4 py-2"
              onClick={() => navigator.clipboard.writeText(key).then(() => (setCopied(true), setTimeout(() => setCopied(false), 2000)))}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="text-xs text-slate-500">Copy it now: it won&apos;t be shown again. Making a new key turns the old one off.</p>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <button type="button" disabled={pending} className="btn-primary rounded-full px-5 py-2" onClick={() => start(async () => setKey(await newExtensionKey()))}>
            {hasKey ? "Make a new key" : "Make a key"}
          </button>
          {hasKey && (
            <button type="button" disabled={pending} className="btn-danger" onClick={() => start(() => removeExtensionKey())}>
              Turn off
            </button>
          )}
        </div>
      )}
    </section>
  );
}

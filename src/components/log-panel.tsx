"use client";

import { useMemo, useState, useTransition } from "react";
import { addActivity } from "@/lib/actions";
import { combine, hm, ymd } from "@/lib/due";
import { Associations } from "./email-composer";
import { FloatingPanel } from "./floating-panel";
import { Picker } from "./picker";
import type { RecordContext } from "./record-context";
import { RichText } from "./rich-text";

export type LogKind = "note" | "call" | "email" | "meeting";

const TITLE: Record<LogKind, string> = { note: "Note", call: "Log call", email: "Log email", meeting: "Log meeting" };

const CALL_OUTCOMES = ["", "Connected", "Left voicemail", "Left live message", "No answer", "Busy", "Wrong number"].map((k) => ({ key: k, label: k || "Select outcome" }));
const MEETING_OUTCOMES = ["", "Scheduled", "Completed", "Rescheduled", "No show", "Canceled"].map((k) => ({ key: k, label: k || "Select outcome" }));

/** Create a note, or log a call, email or meeting that happened outside the CRM. */
export function LogPanel({ kind, ctx, onClose }: { kind: LogKind; ctx: RecordContext; onClose: () => void }) {
  const now = useMemo(() => new Date(), []);
  const [date, setDate] = useState(ymd(now));
  const [time, setTime] = useState(hm(now));
  const [direction, setDirection] = useState(kind === "email" ? "OUTBOUND" : "OUTBOUND");
  const [outcome, setOutcome] = useState("");
  const [contactId, setContactId] = useState(ctx.contact?.id ?? "");
  const [dealId, setDealId] = useState(ctx.dealId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (form: HTMLFormElement) => {
    setError(null);
    const fd = new FormData(form);
    start(async () => {
      try {
        await addActivity(fd);
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message.split("\n")[0]! : "Couldn't save");
      }
    });
  };

  return (
    <FloatingPanel
      title={TITLE[kind]}
      onClose={onClose}
      footer={
        <div className="flex items-center gap-3">
          <button type="submit" form="log-form" disabled={pending} className="btn-primary rounded-full px-5 py-2">
            {pending ? "Saving…" : kind === "note" ? "Create note" : `Log ${kind}`}
          </button>
          {error && <span className="text-sm text-red-600">{error}</span>}
          <span className="ml-auto">
            <Associations ctx={ctx} contactId={contactId} setContactId={setContactId} dealId={dealId} setDealId={setDealId} />
          </span>
        </div>
      }
    >
      <form id="log-form" onSubmit={(e) => { e.preventDefault(); submit(e.currentTarget); }}>
        <input type="hidden" name="type" value={kind} />
        <input type="hidden" name="contactId" value={contactId} />
        <input type="hidden" name="dealId" value={dealId} />
        {kind !== "note" && <input type="hidden" name="occurredAt" value={combine(date, time) ?? ""} />}
        {(kind === "call" || kind === "email") && <input type="hidden" name="direction" value={direction} />}
        {(kind === "call" || kind === "meeting") && <input type="hidden" name="outcome" value={outcome} />}

        {kind !== "note" && (
          <div className="space-y-4 border-b border-slate-200 px-5 py-4">
            {(kind === "email" || kind === "meeting") && (
              <input name="subject" autoFocus placeholder={kind === "email" ? "Subject" : "Meeting title"} className="w-full text-base outline-none placeholder:text-slate-400" />
            )}
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              {kind === "call" && (
                <Labeled label="Call outcome"><Picker value={outcome} options={CALL_OUTCOMES} onChange={setOutcome} /></Labeled>
              )}
              {kind === "meeting" && (
                <Labeled label="Outcome"><Picker value={outcome} options={MEETING_OUTCOMES} onChange={setOutcome} /></Labeled>
              )}
              {(kind === "call" || kind === "email") && (
                <Labeled label="Direction">
                  <Picker
                    value={direction}
                    options={kind === "email" ? [{ key: "OUTBOUND", label: "Sent" }, { key: "INBOUND", label: "Received" }] : [{ key: "OUTBOUND", label: "Outbound" }, { key: "INBOUND", label: "Inbound" }]}
                    onChange={setDirection}
                  />
                </Labeled>
              )}
              <Labeled label="Date">
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="text-sm font-semibold outline-none" />
              </Labeled>
              <Labeled label="Time">
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="text-sm font-semibold outline-none" />
              </Labeled>
            </div>
          </div>
        )}
        <div className="px-5 py-3">
          <RichText
            name="bodyHtml"
            autoFocus={kind === "note" || kind === "call"}
            minHeight={150}
            placeholder={kind === "note" ? "Start typing to leave a note…" : kind === "email" ? "Paste or describe the email…" : `Describe the ${kind}…`}
          />
        </div>
      </form>
    </FloatingPanel>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-sm text-slate-500">{label}</p>
      {children}
    </div>
  );
}

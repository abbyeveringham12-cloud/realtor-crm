import { brand } from "@brand";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { fullName } from "@/lib/format";

/**
 * Claude reads a Quo call transcript and writes a short summary, the things our side promised to
 * send, and the next steps. Saved on the call activity as metadata.ai, shown on the timeline.
 * Needs ANTHROPIC_API_KEY (Netlify env). Runs from the cron (every 5 min), when a contact is opened,
 * and from the "Summarize" button on a call.
 */
export const aiConfigured = () => !!process.env.ANTHROPIC_API_KEY;

const MODEL = "claude-opus-5-5";

const Insights = z.object({
  summary: z.string().describe("2 to 4 plain sentences: who called, what it was about, what was decided."),
  promised: z
    .array(z.string())
    .describe(`Things the ${brand.name} person said THEY would send or share (documents, links, numbers, a proposal, photos, an agreement). Short imperative phrases, e.g. 'Send the proposal'. Empty if none.`),
  nextSteps: z
    .array(
      z.object({
        text: z.string().describe("The step as a short imperative phrase."),
        owner: z.enum(["us", "them", "both"]).describe(`us = ${brand.name}, them = the caller.`),
        when: z.string().nullable().describe("Timing if one was mentioned (e.g. 'Friday', 'next week'), else null."),
      }),
    )
    .describe("Other follow-ups agreed on the call, not repeating the promised items. Empty if none."),
});
export type CallInsights = z.infer<typeof Insights> & { model: string; at: string };

const SYSTEM = `You summarize phone calls for ${brand.name}. The transcript is labelled "${brand.name}" for our team member and "Caller" (or a number) for the other person, usually a lead, client or partner.

Write for a busy owner who skims: plain words, no filler, no speculation. Only list promises and next steps that were actually said on the call. A "promised" item is something the ${brand.name} person committed to send or share; put everything else that someone agreed to do under next steps. If the transcript is too short or garbled to summarize, say so in the summary and leave the lists empty.`;

let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic({ timeout: 25_000, maxRetries: 1 }));

export async function summarizeTranscript(transcript: string, context: { contactName?: string | null; outbound: boolean; durationSec?: number | null }) {
  const header = [
    context.contactName ? `Caller: ${context.contactName}` : null,
    context.outbound ? "Direction: we called them" : "Direction: they called us",
    context.durationSec ? `Length: ${Math.round(context.durationSec / 60)} min` : null,
  ]
    .filter(Boolean)
    .join("\n");
  const res = await anthropic().beta.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(Insights) },
    system: SYSTEM,
    messages: [{ role: "user", content: `${header}\n\n<transcript>\n${transcript}\n</transcript>` }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error(`Claude couldn't summarize this call (${res.stop_reason}).`);
  return { ...res.parsed_output, model: res.model, at: new Date().toISOString() } satisfies CallInsights;
}

type CallMeta = { transcript?: string | null; ai?: CallInsights | null; aiError?: { at: string; message: string; tries: number } | null; durationSec?: number | null };

/** Summarize one call activity and save it. Returns the saved insights. */
export async function summarizeCall(activityId: string) {
  const [row] = await db
    .select({ a: schema.activities, c: schema.contacts })
    .from(schema.activities)
    .leftJoin(schema.contacts, eq(schema.activities.contactId, schema.contacts.id))
    .where(and(eq(schema.activities.id, activityId), eq(schema.activities.type, "call")));
  if (!row) throw new Error("Call not found");
  const m = (row.a.metadata ?? {}) as CallMeta;
  if (!m.transcript) throw new Error("This call has no transcript yet.");
  try {
    const ai = await summarizeTranscript(m.transcript, {
      contactName: row.c ? fullName(row.c) : null,
      outbound: row.a.direction === "OUTBOUND",
      durationSec: m.durationSec,
    });
    await db
      .update(schema.activities)
      .set({ metadata: sql`(coalesce(${schema.activities.metadata}, '{}'::jsonb) - 'aiError') || ${JSON.stringify({ ai })}::jsonb`, updatedAt: new Date() })
      .where(eq(schema.activities.id, activityId));
    return { ai, contactId: row.a.contactId, dealId: row.a.dealId };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const aiError = { at: new Date().toISOString(), message: message.slice(0, 300), tries: (m.aiError?.tries ?? 0) + 1 };
    await db
      .update(schema.activities)
      .set({ metadata: sql`coalesce(${schema.activities.metadata}, '{}'::jsonb) || ${JSON.stringify({ aiError })}::jsonb` })
      .where(eq(schema.activities.id, activityId));
    throw e;
  }
}

/**
 * Summarize calls that have a transcript but no summary yet, newest first, within a time budget.
 * Calls that failed 3 times are left alone (the button on the call can still retry).
 */
export async function summarizePendingCalls(opts: { contactId?: string; limit?: number; budgetMs?: number } = {}) {
  if (!aiConfigured()) return { summarized: 0, failed: 0, skipped: "ANTHROPIC_API_KEY not set" };
  const started = Date.now();
  const a = schema.activities;
  const rows = await db
    .select({ id: a.id, contactId: a.contactId, dealId: a.dealId })
    .from(a)
    .where(
      and(
        eq(a.type, "call"),
        sql`${a.metadata}->>'transcript' is not null`,
        sql`length(${a.metadata}->>'transcript') > 200`,
        sql`${a.metadata}->'ai' is null`,
        sql`coalesce((${a.metadata}->'aiError'->>'tries')::int, 0) < 3`,
        opts.contactId ? eq(a.contactId, opts.contactId) : undefined,
      ),
    )
    .orderBy(desc(a.occurredAt))
    .limit(opts.limit ?? 3);
  let summarized = 0;
  let failed = 0;
  const touched: { contactId: string | null; dealId: string | null }[] = [];
  for (const r of rows) {
    if (Date.now() - started > (opts.budgetMs ?? 18_000)) break;
    try {
      await summarizeCall(r.id);
      summarized++;
      touched.push(r);
    } catch (e) {
      failed++;
      console.warn("[call summaries]", r.id, e instanceof Error ? e.message : e);
    }
  }
  return { summarized, failed, touched };
}

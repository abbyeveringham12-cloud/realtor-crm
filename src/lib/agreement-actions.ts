"use server";

import { terms } from "@brand";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { unfilledFields } from "@/lib/agreement-fields";
import { agreementFileToHtml } from "@/lib/agreement-import";
import {
  clientIp,
  contentHashOf,
  emailClosedNotice,
  emailReviewLink,
  isExpired,
  loadAgreement,
  logEvent,
  logNote,
  newAgreementReference,
  newSigningToken,
  currentTurn,
  OPEN_STATUSES,
  sendLinkTo,
} from "@/lib/agreements";
import { esc } from "@/lib/booking-emails";
import { cleanHtml } from "@/lib/html";
import { currentUser } from "@/lib/session";

const { agreements, agreementSigners, agreementTemplates } = schema;

async function requireUser() {
  const user = await currentUser();
  if (!user) throw new Error("Not signed in");
  return user;
}

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "Something went wrong" });

function revalidateAgreement(a: { id: string; dealId: string | null; contactId: string | null }) {
  revalidatePath("/agreements");
  revalidatePath(`/agreements/${a.id}`);
  if (a.dealId) revalidatePath(`/deals/${a.dealId}`);
  if (a.contactId) revalidatePath(`/contacts/${a.contactId}`);
  revalidatePath("/deals");
}

export async function saveAgreementTemplate(form: FormData) {
  const user = await requireUser();
  const id = String(form.get("id") ?? "");
  const name = String(form.get("name") ?? "").trim() || "Untitled agreement";
  const body = cleanHtml(String(form.get("body") ?? "")) ?? "";
  if (id) {
    await db.update(agreementTemplates).set({ name, body, updatedAt: new Date() }).where(eq(agreementTemplates.id, id));
    revalidatePath("/agreements/templates");
    redirect(`/agreements/templates?id=${id}&saved=1`);
  }
  const [row] = await db.insert(agreementTemplates).values({ name, body, ownerId: user.id }).returning({ id: agreementTemplates.id });
  revalidatePath("/agreements/templates");
  redirect(`/agreements/templates?id=${row.id}&saved=1`);
}

export async function duplicateAgreementTemplate(id: string) {
  const user = await requireUser();
  const [t] = await db.select().from(agreementTemplates).where(eq(agreementTemplates.id, id));
  if (!t) throw new Error("Template not found");
  const [row] = await db.insert(agreementTemplates).values({ name: `${t.name} (copy)`, body: t.body, ownerId: user.id }).returning({ id: agreementTemplates.id });
  revalidatePath("/agreements/templates");
  redirect(`/agreements/templates?id=${row.id}`);
}

export async function deleteAgreementTemplate(id: string) {
  await requireUser();
  await db.delete(agreementTemplates).where(eq(agreementTemplates.id, id));
  revalidatePath("/agreements/templates");
  redirect("/agreements/templates");
}

const sendSchema = z.object({
  templateId: z.uuid().nullable(),
  dealId: z.uuid().nullable(),
  contactId: z.uuid().nullable(),
  title: z.string().trim().min(1, "Give the agreement a title").max(200),
  bodyHtml: z.string().min(1, "The agreement is empty"),
  fields: z.record(z.string(), z.string().max(2000)),
  signers: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Every signer needs a name").max(200),
        email: z.email("Check the signer email addresses").max(320),
        order: z.number().int().min(1).max(20).optional().default(1),
        /** Name on the agreement when it differs from the person signing (e.g. a company). */
        partyName: z.string().trim().max(300).optional().default(""),
      }),
    )
    .min(1, "Add at least one person who needs to sign")
    .max(10, "Up to 10 people can sign one agreement"),
  subject: z.string().trim().max(300),
  message: z.string().max(5000),
  /** Sending a saved draft: it becomes the sent agreement. */
  draftId: z.uuid().nullable().optional(),
  /** DocuSign-style options. */
  signingOrder: z.boolean().optional().default(false),
  reminderDays: z.number().int().min(1).max(30).nullable().optional().default(null),
  expireDays: z.number().int().min(1).max(365).nullable().optional().default(null),
  ccRecipients: z
    .array(z.object({ name: z.string().trim().max(200), email: z.email("Check the email addresses of people receiving a copy").max(320) }))
    .max(100)
    .optional()
    .default([]),
});

const optionValues = (v: { signingOrder: boolean; reminderDays: number | null; expireDays: number | null; ccRecipients: { name: string; email: string }[] }) => ({
  signingOrder: v.signingOrder,
  reminderDays: v.reminderDays,
  expireDays: v.expireDays,
  ccRecipients: v.ccRecipients
    .map((r) => ({ name: r.name.trim(), email: r.email.trim().toLowerCase() }))
    .filter((r, i, all) => r.email && all.findIndex((x) => x.email === r.email) === i),
});

/** Signers sorted into signing order (ties keep the order they were listed); position follows it. */
const ordered = <T extends { order?: number }>(signers: T[], signingOrder: boolean) =>
  signingOrder ? signers.map((s, i) => ({ s, i })).sort((x, y) => (x.s.order ?? 1) - (y.s.order ?? 1) || x.i - y.i).map((x) => x.s) : signers;

const draftSchema = sendSchema.extend({
  title: z.string().trim().max(200),
  bodyHtml: z.string(),
  signers: z
    .array(z.object({ name: z.string().trim().max(200), email: z.string().trim().max(320), order: z.number().int().min(1).max(20).optional().default(1), partyName: z.string().trim().max(300).optional().default("") }))
    .max(10),
  ccRecipients: z.array(z.object({ name: z.string().trim().max(200), email: z.string().trim().max(320) })).max(100).optional().default([]),
});

/** Save the agreement as a draft (nobody is emailed), to finish and send later. */
export async function saveAgreementDraft(input: z.input<typeof draftSchema>): Promise<Result<{ id: string }>> {
  try {
    const user = await requireUser();
    const parsed = draftSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form" };
    const v = parsed.data;
    const bodyHtml = cleanHtml(v.bodyHtml) ?? "";
    const signers = ordered(v.signers.filter((s) => s.name || s.email), v.signingOrder);
    const now = new Date();
    const values = {
      templateId: v.templateId,
      dealId: v.dealId,
      contactId: v.contactId,
      title: v.title || terms.agreementName,
      bodyHtml,
      fields: v.fields,
      contentHash: contentHashOf(bodyHtml, signers),
      emailSubject: v.subject || null,
      emailMessage: v.message || null,
      ...optionValues(v),
      senderId: user.id,
      managerName: user.name,
      managerEmail: user.gmailAddress ?? user.email,
      sentAt: now,
      updatedAt: now,
    };
    const id = await db.transaction(async (tx) => {
      let id = v.draftId ?? null;
      if (id) {
        const [row] = await tx.update(agreements).set(values).where(and(eq(agreements.id, id), eq(agreements.status, "draft"))).returning({ id: agreements.id });
        if (!row) throw new Error("This draft was already sent or deleted.");
        await tx.delete(agreementSigners).where(eq(agreementSigners.agreementId, id));
      } else {
        const [row] = await tx.insert(agreements).values({ ...values, reference: newAgreementReference(now), status: "draft" }).returning({ id: agreements.id });
        id = row.id;
      }
      if (signers.length) {
        await tx.insert(agreementSigners).values(signers.map((s, i) => ({ agreementId: id!, position: i, routingOrder: v.signingOrder ? s.order : 1, name: s.name, email: s.email, partyName: s.partyName || null, tokenHash: newSigningToken().hash })));
      }
      return id;
    });
    revalidateAgreement({ id, dealId: v.dealId, contactId: v.contactId });
    return { ok: true, id };
  } catch (e) {
    return fail(e);
  }
}

/** Throw away a saved draft. */
export async function deleteAgreementDraft(id: string): Promise<Result> {
  try {
    await requireUser();
    const [a] = await db.delete(agreements).where(and(eq(agreements.id, id), eq(agreements.status, "draft"))).returning();
    if (!a) return { ok: false, error: "This draft was already sent or deleted." };
    revalidateAgreement(a);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Freeze the edited agreement and email the sender a link to review and sign it for the company first.
 * The owners are emailed their private links only once the sender has signed (see manager-sign).
 */
export async function sendAgreement(input: z.input<typeof sendSchema>): Promise<Result<{ id: string }>> {
  try {
    const user = await requireUser();
    if (!user.gmailRefreshToken) return { ok: false, error: "Connect Gmail in Settings before sending, so the email goes from your address." };
    const parsed = sendSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form" };
    const v = { ...parsed.data, signers: ordered(parsed.data.signers, parsed.data.signingOrder) };
    const bodyHtml = cleanHtml(v.bodyHtml);
    if (!bodyHtml) return { ok: false, error: "The agreement is empty" };
    const left = unfilledFields(bodyHtml);
    if (left.length) return { ok: false, error: `Fill in ${left.map((k) => `{${k}}`).join(", ")} first (click "Fill in fields").` };
    const emails = v.signers.map((s) => s.email.toLowerCase());
    if (new Set(emails).size !== emails.length) return { ok: false, error: "Each signer needs their own email address." };
    if (v.ccRecipients.some((r) => emails.includes(r.email.toLowerCase()))) return { ok: false, error: "Someone is listed both as signing and as receiving a copy. Pick one." };

    const h = await headers();
    const ip = clientIp(h);
    const ua = h.get("user-agent");
    const now = new Date();
    const managerEmail = user.gmailAddress ?? user.email;
    // Placeholder link hashes nobody holds: the owners get real links after the sender signs.
    const tokens = v.signers.map(() => newSigningToken());

    const agreement = await db.transaction(async (tx) => {
      const row = {
        templateId: v.templateId,
        dealId: v.dealId,
        contactId: v.contactId,
        title: v.title,
        bodyHtml,
        fields: v.fields,
        contentHash: contentHashOf(bodyHtml, v.signers),
        status: "review",
        senderId: user.id,
        managerName: user.name,
        managerEmail,
        emailSubject: v.subject || null,
        emailMessage: v.message || null,
        ...optionValues(v),
        sentAt: now,
        updatedAt: now,
      };
      let a: typeof agreements.$inferSelect;
      if (v.draftId) {
        // Sending a saved draft: the draft row becomes this agreement, with the signers as they are now.
        const [d] = await tx.update(agreements).set(row).where(and(eq(agreements.id, v.draftId), eq(agreements.status, "draft"))).returning();
        if (!d) throw new Error("This draft was already sent or deleted.");
        await tx.delete(agreementSigners).where(eq(agreementSigners.agreementId, d.id));
        a = d;
      } else {
        [a] = await tx.insert(agreements).values({ ...row, reference: newAgreementReference(now) }).returning();
      }
      await tx
        .insert(agreementSigners)
        .values(v.signers.map((s, i) => ({ agreementId: a.id, position: i, routingOrder: v.signingOrder ? s.order : 1, name: s.name, email: s.email.trim(), partyName: s.partyName || null, tokenHash: tokens[i].hash })))
        .returning();
      const actor = { actorName: user.name, actorEmail: managerEmail, ip, userAgent: ua };
      await tx.insert(schema.agreementEvents).values([
        { agreementId: a.id, event: "created", ...actor, at: now },
      ]);
      return { a };
    });

    const { a } = agreement;
    try {
      await emailReviewLink(user, a);
      await logEvent({ agreementId: a.id, event: "review_sent", actorName: user.name, actorEmail: managerEmail, ip, userAgent: ua, detail: `To ${managerEmail}` });
    } catch (e) {
      // The agreement page still has the "Review and sign" button.
      await logEvent({ agreementId: a.id, event: "email_failed", detail: e instanceof Error ? e.message.slice(0, 200) : "Couldn't email the review link" });
    }
    revalidateAgreement(a);
    return { ok: true, id: a.id };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Cancel or void an agreement that's still out for signature. Both stop the signing links working and
 * email everyone who was sent a link (sender and CC copied). Cancel = no longer going ahead; Void = this
 * version is wrong. With correct, voiding also starts a new draft copy to fix and send again.
 */
export async function closeAgreement(id: string, kind: "cancelled" | "voided", reason: string, opts?: { correct?: boolean }): Promise<Result<{ draftId?: string }>> {
  try {
    const user = await requireUser();
    const h = await headers();
    const why = reason.trim().slice(0, 1000) || null;
    const now = new Date();
    const [a] = await db
      .update(agreements)
      .set({ status: kind, voidedAt: now, voidReason: why, updatedAt: now })
      .where(and(eq(agreements.id, id), inArray(agreements.status, [...OPEN_STATUSES])))
      .returning();
    if (!a) return { ok: false, error: `Only an agreement that's still waiting for signatures can be ${kind}.` };
    const word = kind === "cancelled" ? "cancelled" : "voided";
    await logEvent({ agreementId: id, event: kind, actorName: user.name, actorEmail: user.email, ip: clientIp(h), userAgent: h.get("user-agent"), detail: why });
    await logNote(a, user.id, `Agreement ${word}: ${a.title}`, `<p><a href="/agreements/${a.id}">${esc(a.title)}</a> (${esc(a.reference)}) was ${word}${why ? `: ${esc(why)}` : "."} The signing links no longer work.</p>`);

    // Tell the owners who were sent a link (in "review" nobody but the sender has one yet).
    const signers = await db.select().from(agreementSigners).where(eq(agreementSigners.agreementId, id)).orderBy(asc(agreementSigners.position));
    const told = signers.filter((s) => s.emailedAt || s.signedAt || s.viewedAt);
    if (user.gmailRefreshToken) {
      try {
        const to = await emailClosedNotice(user, a, told, kind, why, { correcting: !!opts?.correct });
        await logEvent({ agreementId: id, event: "notified", actorName: user.name, actorEmail: user.email, detail: to.length ? `To ${to.join(", ")}` : "Only the sender had a link" });
      } catch (e) {
        await logEvent({ agreementId: id, event: "email_failed", detail: e instanceof Error ? e.message.slice(0, 200) : "Couldn't email the parties" });
      }
    }

    let draftId: string | undefined;
    if (kind === "voided" && opts?.correct) {
      const [d] = await db
        .insert(agreements)
        .values({
          reference: newAgreementReference(now),
          status: "draft",
          templateId: a.templateId,
          dealId: a.dealId,
          contactId: a.contactId,
          title: a.title,
          bodyHtml: a.bodyHtml,
          fields: a.fields,
          contentHash: a.contentHash,
          emailSubject: a.emailSubject,
          emailMessage: a.emailMessage,
          signingOrder: a.signingOrder,
          reminderDays: a.reminderDays,
          expireDays: a.expireDays,
          ccRecipients: a.ccRecipients,
          senderId: user.id,
          managerName: user.name,
          managerEmail: user.gmailAddress ?? user.email,
          sentAt: now,
        })
        .returning({ id: agreements.id });
      if (signers.length) {
        await db.insert(agreementSigners).values(signers.map((s) => ({ agreementId: d.id, position: s.position, routingOrder: s.routingOrder, name: s.name, partyName: s.partyName, email: s.email, tokenHash: newSigningToken().hash })));
      }
      draftId = d.id;
    }
    revalidateAgreement(a);
    return { ok: true, draftId };
  } catch (e) {
    return fail(e);
  }
}

/** Kept for older callers: void without a corrected copy. */
export async function voidAgreement(id: string, reason: string): Promise<Result> {
  return closeAgreement(id, "voided", reason);
}

/**
 * Resend: everyone who hasn't signed (or declined) yet gets a fresh link; people who already signed
 * aren't emailed. Still waiting on the sender? Re-send them their "review and sign first" email.
 */
export async function resendAgreement(id: string): Promise<Result<{ count: number }>> {
  try {
    const user = await requireUser();
    if (!user.gmailRefreshToken) return { ok: false, error: "Connect Gmail in Settings first." };
    const loaded = await loadAgreement(id);
    if (!loaded) return { ok: false, error: "Agreement not found" };
    const { agreement: a, signers } = loaded;
    const h = await headers();
    const ctx = { ip: clientIp(h), userAgent: h.get("user-agent") };
    if (a.status === "review") {
      await emailReviewLink(user, a);
      await logEvent({ agreementId: id, event: "review_sent", actorName: user.name, actorEmail: user.email, ...ctx, detail: "Re-sent to the sender" });
      return { ok: true, count: 1 };
    }
    if (a.status !== "sent") return { ok: false, error: "This agreement is closed." };
    if (isExpired(a)) return { ok: false, error: "The signing links have expired. Void it and send a new one." };
    // With a signing order, only the owners whose turn it is.
    const waiting = a.signingOrder ? currentTurn(signers) : signers.filter((s) => !s.signedAt && !s.declinedAt);
    if (!waiting.length) return { ok: false, error: "Everyone has already signed." };
    let count = 0;
    for (const s of waiting) if (await sendLinkTo(user, a, s, { event: "resent", ...ctx })) count++;
    revalidateAgreement(a);
    if (!count) return { ok: false, error: "The email couldn't be sent. Check Gmail in Settings." };
    return { ok: true, count };
  } catch (e) {
    return fail(e);
  }
}

/** Email one signer a fresh link (the old one stops working). */
export async function resendSigningLink(signerId: string): Promise<Result> {
  try {
    const user = await requireUser();
    if (!user.gmailRefreshToken) return { ok: false, error: "Connect Gmail in Settings first." };
    const [row] = await db
      .select({ s: agreementSigners, a: agreements })
      .from(agreementSigners)
      .innerJoin(agreements, eq(agreementSigners.agreementId, agreements.id))
      .where(and(eq(agreementSigners.id, signerId), isNull(agreementSigners.signedAt)));
    if (!row || row.a.status !== "sent" || isExpired(row.a)) return { ok: false, error: "That person has already signed, or the agreement is closed." };
    const h = await headers();
    if (!(await sendLinkTo(user, row.a, row.s, { event: "resent", ip: clientIp(h), userAgent: h.get("user-agent") }))) return { ok: false, error: "The email couldn't be sent." };
    revalidateAgreement(row.a);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

const correctSchema = z.object({
  signerId: z.uuid(),
  name: z.string().trim().min(1, "Enter their name").max(200),
  email: z.email("Check the email address").max(320),
  /** Name on the agreement when it's different from the person signing (e.g. a company); empty = same as name. */
  partyName: z.string().trim().max(300).optional().default(""),
  /** Also swap the old name for the new one in the agreement text (the parties line at the top). */
  updateText: z.boolean().optional().default(true),
});

/**
 * Replace every whole occurrence of one name with another in the agreement HTML. The editor may have
 * stored quotes/apostrophes either escaped or plain, so both spellings are tried.
 */
function swapName(html: string, from: string, to: string) {
  if (!from.trim()) return { html, count: 0 };
  const light = (x: string) => x.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
  let count = 0;
  let out = html;
  for (const old of [...new Set([esc(from), light(from)])]) {
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^\\p{L}\\p{N}])`, "gu");
    out = out.replace(pattern, (_m, pre: string) => {
      count++;
      return pre + light(to);
    });
  }
  return { html: out, count };
}

/**
 * Correct a signer who hasn't signed yet (wrong name or email) without voiding. Their old link stops
 * working; if they were already emailed, the corrected address gets a fresh link.
 */
export async function correctSigner(input: z.input<typeof correctSchema>): Promise<Result<{ textChanged: number }>> {
  try {
    const user = await requireUser();
    const parsed = correctSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form" };
    const { signerId, name, email, updateText } = parsed.data;
    const partyName = parsed.data.partyName || null;
    const loaded = await (async () => {
      const [r] = await db.select({ agreementId: agreementSigners.agreementId }).from(agreementSigners).where(eq(agreementSigners.id, signerId));
      return r ? loadAgreement(r.agreementId) : null;
    })();
    if (!loaded) return { ok: false, error: "Signer not found" };
    const { agreement: a, signers } = loaded;
    const s = signers.find((x) => x.id === signerId)!;
    if (!(OPEN_STATUSES as readonly string[]).includes(a.status) || isExpired(a)) return { ok: false, error: "This agreement is closed." };
    if (s.signedAt || s.declinedAt) return { ok: false, error: "This person has already responded, so they can't be changed." };
    if (signers.some((x) => x.id !== signerId && x.email.toLowerCase() === email.toLowerCase())) return { ok: false, error: "Another signer already uses that email." };
    const sameEmail = s.email.toLowerCase() === email.toLowerCase();
    if (s.name === name && sameEmail && (s.partyName ?? null) === partyName) return { ok: true, textChanged: 0 };

    // The name shown at the top of the agreement: the company (or other party) if set, else the person.
    const oldParty = s.partyName || s.name;
    const newParty = partyName || name;
    let bodyHtml = a.bodyHtml;
    let textChanged = 0;
    if (updateText && oldParty !== newParty) {
      const othersSigned = signers.filter((x) => x.id !== signerId && x.signedAt);
      if (othersSigned.length)
        return {
          ok: false,
          error: `${othersSigned.map((x) => x.signedName || x.name).join(", ")} already signed the current wording, so the text can't change now. Untick "Also change the name at the top of the agreement", or Void and send a corrected copy.`,
        };
      const swapped = swapName(bodyHtml, oldParty, newParty);
      bodyHtml = swapped.html;
      textChanged = swapped.count;
    }

    const now = new Date();
    const updated = signers.map((x) => (x.id === signerId ? { ...x, name, email } : x));
    const fields = { ...(a.fields ?? {}) };
    if (textChanged && fields.owner_names) fields.owner_names = fields.owner_names.split(oldParty).join(newParty);
    await db.transaction(async (tx) => {
      // A new email address needs a new link; a name-only fix keeps their current link working.
      await tx
        .update(agreementSigners)
        .set({ name, email, partyName, ...(sameEmail ? {} : { tokenHash: newSigningToken().hash, viewedAt: null }), updatedAt: now })
        .where(eq(agreementSigners.id, signerId));
      await tx.update(agreements).set({ bodyHtml, fields, contentHash: contentHashOf(bodyHtml, updated), updatedAt: now }).where(eq(agreements.id, a.id));
    });
    const h = await headers();
    const ctx = { ip: clientIp(h), userAgent: h.get("user-agent") };
    const who = (n: string, p: string | null, e: string) => `${n}${p ? ` for ${p}` : ""} <${e}>`;
    await logEvent({
      agreementId: a.id,
      signerId,
      event: "corrected",
      actorName: user.name,
      actorEmail: user.email,
      ...ctx,
      detail: `${who(s.name, s.partyName, s.email)} → ${who(name, partyName, email)}${textChanged ? `; agreement text updated (${textChanged} place${textChanged === 1 ? "" : "s"})` : ""}`,
    });
    if (a.status === "sent" && s.emailedAt && !sameEmail && user.gmailRefreshToken) await sendLinkTo(user, { ...a, bodyHtml }, { id: signerId, name, email }, { event: "sent", ...ctx });
    revalidateAgreement(a);
    return { ok: true, textChanged };
  } catch (e) {
    return fail(e);
  }
}

/** Read an uploaded Word or PDF agreement and return it as template HTML for the editor. */
export async function importAgreementFile(form: FormData): Promise<Result<{ html: string; name: string }>> {
  try {
    await requireUser();
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) return { ok: false, error: "Choose a file to upload." };
    if (file.size > 5 * 1024 * 1024) return { ok: false, error: "That file is over 5 MB." };
    const html = await agreementFileToHtml({ name: file.name, type: file.type, data: Buffer.from(await file.arrayBuffer()) });
    if (!html) return { ok: false, error: "No text found in that file." };
    const name = file.name.replace(/\.(docx|pdf)$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
    return { ok: true, html, name };
  } catch (e) {
    return fail(e);
  }
}

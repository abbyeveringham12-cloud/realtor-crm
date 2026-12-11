import { automationStages, brand, terms } from "@brand";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Agreement, AgreementSigner, User } from "@/db/schema";
import { mt, renderAgreementPdf, type AuditForPdf, type SignatureForPdf } from "@/lib/agreement-pdf";
import { DEFAULT_AGREEMENT_HTML, DEFAULT_AGREEMENT_NAME } from "@/lib/agreement-fields";
import { appOrigin, esc } from "@/lib/booking-emails";
import { sendGmail } from "@/lib/gmail";
import { htmlToText } from "@/lib/html";
import { questionsLine } from "@/lib/brand-text";

const C = brand.colors;
const FONT = `${brand.font},Arial,Helvetica,sans-serif`;
const FOOTER = [brand.legalName, brand.phone].filter(Boolean).join(" · ");

const { agreements, agreementSigners, agreementEvents, agreementTemplates, activities, deals, stages, stageHistory } = schema;

export const STATUS_LABEL: Record<string, string> = { draft: "Draft", review: "Waiting for you to sign", sent: "Waiting for signature", completed: "Signed", declined: "Declined", cancelled: "Cancelled", voided: "Voided", expired: "Expired" };
export const STATUS_STYLE: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700",
  review: "bg-sky-50 text-sky-800",
  sent: "bg-amber-50 text-amber-800",
  completed: "bg-emerald-50 text-emerald-700",
  declined: "bg-rose-50 text-rose-700",
  cancelled: "bg-slate-100 text-slate-600",
  voided: "bg-slate-100 text-slate-600",
  expired: "bg-slate-100 text-slate-600",
};

/** Statuses where the agreement is still out for signature and can be resent, cancelled or voided. */
export const OPEN_STATUSES = ["review", "sent"] as const;

export const EVENT_LABEL: Record<string, string> = {
  created: "Created",
  review_sent: "Sent to the sender to sign first",
  sent: "Sent for signature",
  manager_signed: `Signed for ${brand.name}`,
  viewed: "Opened",
  signed: "Signed",
  completed: "Completed",
  declined: "Declined",
  cancelled: "Cancelled",
  voided: "Voided",
  resent: "Link re-sent",
  notified: "Parties notified",
  reminded: "Automatic reminder sent",
  corrected: "Signer corrected",
  expired: "Expired",
  emailed: "Signed copy emailed",
  email_failed: "Email failed",
};

export const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

/** A new signing link token (sent in the email) and the hash we keep. */
export function newSigningToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: sha256(token) };
}

export const signingUrl = (token: string) => `${appOrigin()}/sign/${token}`;

export function newAgreementReference(now = new Date()) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: brand.timeZone, year: "2-digit", month: "2-digit", day: "2-digit" }).format(now).replace(/-/g, "");
  return `AGR-${ymd}-${randomBytes(3).toString("hex").toUpperCase().slice(0, 4)}`;
}

/** The fingerprint of exactly what gets signed: the text plus who signs it. */
export const contentHashOf = (bodyHtml: string, signers: { name: string; email: string }[]) =>
  sha256(JSON.stringify({ bodyHtml, signers: signers.map((s) => ({ name: s.name, email: s.email.toLowerCase() })) }));

/** The visitor's IP: Netlify's header first, then the usual proxy header. */
export function clientIp(h: Headers) {
  return h.get("x-nf-client-connection-ip") || h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
}

/** Templates, making sure the starter agreement exists the first time anyone looks. */
export async function listAgreementTemplates() {
  let rows = await db.select().from(agreementTemplates).orderBy(asc(agreementTemplates.name));
  if (!rows.length) {
    await db.insert(agreementTemplates).values({ name: DEFAULT_AGREEMENT_NAME, body: DEFAULT_AGREEMENT_HTML });
    rows = await db.select().from(agreementTemplates).orderBy(asc(agreementTemplates.name));
  }
  return rows;
}

export async function logEvent(e: {
  agreementId: string;
  event: string;
  signerId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  detail?: string | null;
  at?: Date;
}) {
  await db.insert(agreementEvents).values({ ...e, at: e.at ?? new Date() });
}

export async function loadAgreement(id: string) {
  const [a] = await db.select().from(agreements).where(eq(agreements.id, id));
  if (!a) return null;
  const [signers, events, sender] = await Promise.all([
    db.select().from(agreementSigners).where(eq(agreementSigners.agreementId, id)).orderBy(asc(agreementSigners.position)),
    db.select().from(agreementEvents).where(eq(agreementEvents.agreementId, id)).orderBy(asc(agreementEvents.at)),
    a.senderId ? db.query.users.findFirst({ where: eq(schema.users.id, a.senderId) }) : Promise.resolve(undefined),
  ]);
  return { agreement: a, signers, events, sender: sender ?? null };
}

export async function signerByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [row] = await db
    .select({ signer: agreementSigners, agreement: agreements })
    .from(agreementSigners)
    .innerJoin(agreements, eq(agreementSigners.agreementId, agreements.id))
    .where(eq(agreementSigners.tokenHash, sha256(token)));
  return row ?? null;
}

/** Signature blocks for the PDF: each signer, then the company. */
function signaturesFor(a: Agreement, signers: AgreementSigner[]): SignatureForPdf[] {
  return [
    ...signers.map((s) => ({
      role: terms.signerRole,
      ...(s.partyName ? { company: s.partyName, title: "Authorized Signatory" } : {}),
      name: s.signedName || s.name,
      email: s.email,
      image: s.signatureData,
      signedAt: s.signedAt,
    })),
    {
      role: terms.companyRole,
      company: brand.legalName.toUpperCase(),
      name: a.managerName ?? "Authorized Agent",
      title: "Authorized Agent",
      image: a.managerSignatureData,
      typed: a.managerSignedAt && !a.managerSignatureData ? a.managerName : null,
      signedAt: a.managerSignedAt,
    },
  ];
}

/** The PDF as it stands: signatures so far, and the certificate once everyone has signed. */
export async function buildAgreementPdf(id: string) {
  const loaded = await loadAgreement(id);
  if (!loaded) return null;
  const { agreement: a, signers, events, sender } = loaded;
  if (a.status === "completed" && a.signedPdf) return Buffer.from(a.signedPdf);
  const nameOf = (e: (typeof events)[number]) => e.actorName ?? e.actorEmail ?? null;
  const audit: AuditForPdf | null =
    a.status === "completed"
      ? {
          reference: a.reference,
          title: a.title,
          contentHash: a.contentHash,
          sentBy: sender ? `${sender.name} <${a.managerEmail ?? sender.email}>` : (a.managerName ?? brand.name),
          sentAt: a.sentAt,
          completedAt: a.completedAt,
          signers: signers.map((s) => ({
            name: `${s.signedName || s.name}${s.partyName ? ` for ${s.partyName}` : ""}`,
            email: s.email,
            ip: s.ip,
            userAgent: s.userAgent,
            viewedAt: s.viewedAt,
            signedAt: s.signedAt,
            method: s.signatureKind === "typed" ? "Typed" : s.signatureKind === "drawn" ? "Drawn" : null,
          })),
          events: events.map((e) => ({ at: e.at, event: EVENT_LABEL[e.event] ?? e.event, who: nameOf(e), ip: e.ip, detail: e.detail })),
        }
      : null;
  return renderAgreementPdf({ reference: a.reference, title: a.title, bodyHtml: a.bodyHtml, signatures: signaturesFor(a, signers), audit });
}

const pdfName = (a: Pick<Agreement, "title" | "reference">) => `${a.title.replace(/[^\w\- ]+/g, "").trim() || "Agreement"} - ${a.reference}.pdf`;
export { pdfName };

/** Branded email shell, same look as the booking emails. */
function emailCard(inner: string) {
  return `<div style="font-family:${FONT};font-size:14px;color:#1f2937;max-width:560px">${inner}<p style="margin-top:24px;color:#6b7280;font-size:12px">${esc(FOOTER)}</p></div>`;
}

function button(href: string, label: string) {
  return `<p style="margin:24px 0"><a href="${esc(href)}" style="background:${C.primary};color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;display:inline-block">${esc(label)}</a></p>`;
}

/** The "please sign" email to one signer, from the sender's Gmail. */
export async function emailSigningLink(sender: User, a: Agreement, signer: { name: string; email: string }, token: string, opts?: { reminder?: boolean }) {
  const first = signer.name.trim().split(/\s+/)[0] || "there";
  const message = a.emailMessage?.trim()
    ? a.emailMessage
        .trim()
        .split(/\n{2,}/)
        .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
        .join("")
    : `<p>Your ${esc(a.title)} from ${esc(brand.name)} is ready to review and sign.</p>`;
  const html = emailCard(`<p>Hi ${esc(first)},</p>${message}
<div style="border:1px solid ${C.light};border-top:6px solid ${C.primary};border-radius:12px;padding:20px;margin:16px 0">
<p style="margin:0;color:${C.dark};font-weight:700;font-size:16px">${esc(a.title)}</p>
<p style="margin:4px 0 0;color:#6b7280;font-size:12px">Reference ${esc(a.reference)}</p>
${button(signingUrl(token), "Review and sign")}
<p style="margin:0;color:#6b7280;font-size:12px">This link is just for you (${esc(signer.email)}). Please don't forward it.</p>
${a.expiresAt ? `<p style="margin:6px 0 0;color:#6b7280;font-size:12px">Please sign by ${esc(mt(a.expiresAt))}, when this link expires.</p>` : ""}
</div>
<p>${esc(questionsLine)}</p>
<p>${esc(sender.name)}<br>${esc(brand.legalName)}</p>`);
  const subject = (opts?.reminder ? "Reminder: " : "") + (a.emailSubject?.trim() || `Please sign: ${a.title}`);
  const from = sender.gmailAddress ?? sender.email;
  const sent = await sendGmail(sender, { from, fromName: sender.name, to: [signer.email], subject, html, text: htmlToText(html) });
  // Log it on the record like any other email (without the private link in the text).
  await db.insert(activities).values({
    type: "email",
    direction: "OUTBOUND",
    subject,
    body: `${opts?.reminder ? "Reminder sent" : "Sent"} to ${signer.name} for e-signature: ${a.title} (${a.reference}).`,
    bodyHtml: `<p>${opts?.reminder ? "Reminder sent" : "Sent"} to ${esc(signer.name)} &lt;${esc(signer.email)}&gt; for e-signature: <a href="/agreements/${a.id}">${esc(a.title)}</a> (${esc(a.reference)}).</p>`,
    contactId: a.contactId,
    dealId: a.dealId,
    ownerId: sender.id,
    occurredAt: new Date(),
    externalId: `gmail:${sent.id}`,
    metadata: { source: "agreement", agreementId: a.id, from, to: [signer.email], threadId: sent.threadId },
  });
}

/**
 * Tell everyone the agreement was cancelled or voided: each signer who was emailed a link, with the
 * sender copied. Their links stop working. Logged on the contact/deal timeline like any email.
 */
export async function emailClosedNotice(sender: User, a: Agreement, signers: AgreementSigner[], kind: "cancelled" | "voided" | "expired", reason: string | null, opts?: { correcting?: boolean }) {
  const from = sender.gmailAddress ?? sender.email;
  const word = kind;
  const why = reason ? `<p>Reason: “${esc(reason)}”</p>` : "";
  const next =
    kind === "voided"
      ? opts?.correcting
        ? "<p>We'll send you a corrected version to sign shortly. Please sign that one instead.</p>"
        : "<p>If a new version is needed, we'll send it to you separately.</p>"
      : kind === "expired"
        ? "<p>If you'd still like to go ahead, reply to this email and we'll send you a new one.</p>"
        : "<p>No further action is needed from you.</p>";
  const html = emailCard(`<p>Hi,</p>
<p>The ${esc(a.title)} (reference ${esc(a.reference)}) ${kind === "expired" ? `expired on ${esc(mt(a.expiresAt ?? new Date()))} before everyone signed` : `has been ${word} by ${esc(brand.name)}`}. The signing link we sent you no longer works${signers.some((s) => s.signedAt) ? ", and any signatures already added will not take effect" : ""}.</p>
${why}${next}
<p>${esc(questionsLine)}</p>
<p>${esc(sender.name)}<br>${esc(brand.legalName)}</p>`);
  const subject = `${kind[0].toUpperCase()}${kind.slice(1)}: ${a.title}`;
  const to = signers.map((s) => s.email);
  const cc = [from, ...ccEmailsOf(a)].filter((e, i, all) => all.indexOf(e) === i && !to.includes(e));
  const sent = await sendGmail(sender, { from, fromName: sender.name, to: to.length ? to : [from], cc: to.length ? cc : undefined, subject, html, text: htmlToText(html) });
  if (!to.length) return [];
  await db.insert(activities).values({
    type: "email",
    direction: "OUTBOUND",
    subject,
    body: `Told ${signers.map((s) => s.name).join(", ")} that ${a.title} (${a.reference}) was ${word}.${reason ? ` Reason: ${reason}` : ""}`,
    bodyHtml: `<p>Told ${esc(signers.map((s) => s.name).join(", "))} that <a href="/agreements/${a.id}">${esc(a.title)}</a> (${esc(a.reference)}) was ${word}.${reason ? ` Reason: “${esc(reason)}”` : ""}</p>`,
    contactId: a.contactId,
    dealId: a.dealId,
    ownerId: sender.id,
    occurredAt: new Date(),
    externalId: `gmail:${sent.id}`,
    metadata: { source: "agreement", agreementId: a.id, from, to, threadId: sent.threadId },
  });
  return to;
}

/** The sender's own "review and sign first" email: a link to sign for the company in the CRM. */
export async function emailReviewLink(sender: User, a: Agreement) {
  const first = sender.name.trim().split(/\s+/)[0] || "there";
  const from = sender.gmailAddress ?? sender.email;
  const html = emailCard(`<p>Hi ${esc(first)},</p>
<p>Your ${esc(a.title)} is ready for you to review and sign for ${esc(brand.name)}. The signers get their signing links as soon as you sign.</p>
<div style="border:1px solid ${C.light};border-top:6px solid ${C.primary};border-radius:12px;padding:20px;margin:16px 0">
<p style="margin:0;color:${C.dark};font-weight:700;font-size:16px">${esc(a.title)}</p>
<p style="margin:4px 0 0;color:#6b7280;font-size:12px">Reference ${esc(a.reference)}</p>
${button(`${appOrigin()}/agreements/${a.id}/sign`, "Review and sign")}
<p style="margin:0;color:#6b7280;font-size:12px">Opens in the CRM. Not right? Void it there and send a new one.</p>
</div>`);
  await sendGmail(sender, { from, fromName: brand.appName, to: [from], subject: `Review and sign first: ${a.title}`, html, text: htmlToText(html) });
}

/**
 * The company has signed: give every signer who hasn't signed a fresh private link and email it, then
 * move the deal to the "agreement sent" stage (brand.config.ts).
 */
export async function emailOwnersToSign(sender: User, a: Agreement, ctx: { ip: string | null; userAgent: string | null }) {
  const signers = await db
    .select()
    .from(agreementSigners)
    .where(and(eq(agreementSigners.agreementId, a.id), isNull(agreementSigners.signedAt)))
    .orderBy(asc(agreementSigners.position));
  // The link expiry clock starts now, when the owners are emailed.
  if (a.expireDays) {
    const expiresAt = new Date(Date.now() + a.expireDays * DAY);
    await db.update(agreements).set({ expiresAt }).where(eq(agreements.id, a.id));
    a = { ...a, expiresAt };
  }
  // With a signing order, only the first in line (everyone sharing order 1) is emailed now; the next after they sign.
  for (const s of a.signingOrder ? currentTurn(signers) : signers) await sendLinkTo(sender, a, s, { event: "sent", ...ctx });
  await advanceDealToStage(a.dealId, automationStages.agreementSent);
}

const DAY = 24 * 60 * 60 * 1000;

/** Emails of the "Receives a copy" recipients. */
export const ccEmailsOf = (a: Pick<Agreement, "ccRecipients">) => (a.ccRecipients ?? []).map((r) => r.email);

/**
 * With a signing order: the signers whose turn it is, i.e. those still to respond who share the lowest
 * order number. Everyone still to respond when there's no order.
 */
export function currentTurn<T extends { signedAt: Date | null; declinedAt?: Date | null; routingOrder: number }>(signers: T[]) {
  const left = signers.filter((s) => !s.signedAt && !s.declinedAt);
  if (!left.length) return [];
  const turn = Math.min(...left.map((s) => s.routingOrder));
  return left.filter((s) => s.routingOrder === turn);
}

/**
 * Give one signer a fresh private link (their old one stops working) and email it. event says how it's
 * logged: sent (first time), resent (by hand) or reminded (automatic). Returns false if the email failed.
 */
export async function sendLinkTo(
  sender: User,
  a: Agreement,
  s: { id: string; name: string; email: string },
  opts: { event: "sent" | "resent" | "reminded"; ip?: string | null; userAgent?: string | null },
) {
  const from = sender.gmailAddress ?? sender.email;
  const { token, hash } = newSigningToken();
  await db.update(agreementSigners).set({ tokenHash: hash, emailedAt: new Date(), updatedAt: new Date() }).where(eq(agreementSigners.id, s.id));
  try {
    await emailSigningLink(sender, a, s, token, { reminder: opts.event !== "sent" });
    await logEvent({ agreementId: a.id, signerId: s.id, event: opts.event, actorName: opts.event === "reminded" ? brand.appName : sender.name, actorEmail: from, ip: opts.ip ?? null, userAgent: opts.userAgent ?? null, detail: `To ${s.name} <${s.email}>` });
    return true;
  } catch (e) {
    await logEvent({ agreementId: a.id, signerId: s.id, event: "email_failed", detail: `To ${s.email}: ${e instanceof Error ? e.message.slice(0, 200) : "couldn't send"}` });
    return false;
  }
}

/** With a signing order: after someone signs, email the next owner in line (if they haven't had a link yet). */
export async function emailNextInOrder(agreementId: string) {
  const loaded = await loadAgreement(agreementId);
  if (!loaded || !loaded.agreement.signingOrder || loaded.agreement.status !== "sent" || !loaded.sender?.gmailRefreshToken) return;
  for (const next of currentTurn(loaded.signers)) if (!next.emailedAt) await sendLinkTo(loaded.sender, loaded.agreement, next, { event: "sent" });
}

/** The signing link can no longer be used because the expiry date has passed. */
export const isExpired = (a: Pick<Agreement, "status" | "expiresAt">, now = new Date()) => a.status === "expired" || (a.status === "sent" && !!a.expiresAt && a.expiresAt <= now);

/**
 * Called by the 5-minute cron: expire agreements past their expiry date (telling everyone), and send
 * automatic reminders to owners who haven't signed, every reminderDays days since their last email.
 */
export async function runAgreementAutomation(now = new Date()) {
  let expired = 0;
  let reminded = 0;
  const due = await db
    .update(agreements)
    .set({ status: "expired", updatedAt: now })
    .where(and(eq(agreements.status, "sent"), lte(agreements.expiresAt, now)))
    .returning();
  for (const a of due) {
    expired++;
    await logEvent({ agreementId: a.id, event: "expired", detail: "The signing links reached their expiry date", at: now });
    const loaded = await loadAgreement(a.id);
    if (!loaded) continue;
    await logNote(a, a.senderId, `Agreement expired: ${a.title}`, `<p><a href="/agreements/${a.id}">${esc(a.title)}</a> (${esc(a.reference)}) expired before everyone signed. The signing links no longer work.</p>`);
    if (loaded.sender?.gmailRefreshToken) {
      try {
        const to = await emailClosedNotice(loaded.sender, a, loaded.signers.filter((s) => s.emailedAt && !s.signedAt), "expired", null);
        await logEvent({ agreementId: a.id, event: "notified", detail: to.length ? `To ${to.join(", ")}` : "To the sender" });
      } catch (e) {
        await logEvent({ agreementId: a.id, event: "email_failed", detail: e instanceof Error ? e.message.slice(0, 200) : "Couldn't email the expiry notice" });
      }
    }
  }

  const waiting = await db
    .select({ s: agreementSigners, a: agreements })
    .from(agreementSigners)
    .innerJoin(agreements, eq(agreementSigners.agreementId, agreements.id))
    .where(
      and(
        eq(agreements.status, "sent"),
        isNotNull(agreements.reminderDays),
        isNull(agreementSigners.signedAt),
        isNull(agreementSigners.declinedAt),
        isNotNull(agreementSigners.emailedAt),
        sql`${agreementSigners.emailedAt} <= ${now.toISOString()}::timestamptz - make_interval(days => ${agreements.reminderDays}::int)`,
      ),
    )
    .limit(25);
  const senders = new Map<string, User | null>();
  for (const { s, a } of waiting) {
    if (!a.senderId) continue;
    if (!senders.has(a.senderId)) senders.set(a.senderId, (await db.query.users.findFirst({ where: eq(schema.users.id, a.senderId) })) ?? null);
    const sender = senders.get(a.senderId);
    if (!sender?.gmailRefreshToken) continue;
    if (await sendLinkTo(sender, a, s, { event: "reminded" })) reminded++;
  }
  return { expired, reminded };
}

/**
 * Move the deal to the stage with this label (e.g. "Agreement sent"), but only forward along the
 * board, never back from a later stage or out of a won/lost stage.
 */
export async function advanceDealToStage(dealId: string | null, label: string) {
  if (!dealId || !label) return;
  await db.transaction(async (tx) => {
    const [deal] = await tx.select().from(deals).where(eq(deals.id, dealId));
    if (!deal) return;
    const [target] = await tx.select().from(stages).where(sql`lower(${stages.label}) = ${label.toLowerCase()}`).limit(1);
    const [current] = await tx.select().from(stages).where(eq(stages.id, deal.stageId));
    if (!target || !current || target.id === current.id) return;
    if (current.kind !== "open" || current.position > target.position) return;
    const now = new Date();
    await tx.update(stageHistory).set({ exitedAt: now }).where(and(eq(stageHistory.dealId, dealId), isNull(stageHistory.exitedAt)));
    await tx.insert(stageHistory).values({ dealId, stageId: target.id, enteredAt: now });
    await tx.update(deals).set({ stageId: target.id, stageEnteredAt: now, updatedAt: now }).where(eq(deals.id, dealId));
  });
}

/** A note on the contact/deal timeline. */
export async function logNote(a: Agreement, ownerId: string | null, subject: string, html: string) {
  await db.insert(activities).values({
    type: "note",
    subject,
    body: htmlToText(html),
    bodyHtml: html,
    contactId: a.contactId,
    dealId: a.dealId,
    ownerId,
    occurredAt: new Date(),
    metadata: { source: "agreement", agreementId: a.id },
  });
}

/**
 * Everyone has signed: freeze the signed PDF (with certificate), email it to all signers and the
 * sender, note it on the deal and move the deal to the "agreement signed" stage (brand.config.ts).
 */
export async function completeAgreement(id: string) {
  const now = new Date();
  const [claimed] = await db
    .update(agreements)
    .set({ status: "completed", completedAt: now, updatedAt: now })
    .where(and(eq(agreements.id, id), eq(agreements.status, "sent")))
    .returning();
  if (!claimed) return; // someone else finished it first
  await logEvent({ agreementId: id, event: "completed", detail: "All parties have signed", at: now });
  const pdf = (await buildAgreementPdf(id))!;
  const pdfHash = sha256(pdf);
  await db.update(agreements).set({ signedPdf: pdf, signedPdfHash: pdfHash, updatedAt: new Date() }).where(eq(agreements.id, id));

  const loaded = (await loadAgreement(id))!;
  const { agreement: a, signers, sender } = loaded;
  const names = signers.map((s) => s.signedName || s.name).join(", ");
  await logNote(
    a,
    a.senderId,
    `Agreement signed: ${a.title}`,
    `<p><b>${esc(a.title)}</b> (${esc(a.reference)}) was signed by ${esc(names)} and ${esc(brand.name)}. <a href="/agreements/${a.id}">Open the agreement</a> to download the signed PDF and signing certificate.</p>`,
  );
  await advanceDealToStage(a.dealId, automationStages.agreementSigned);

  if (sender?.gmailRefreshToken) {
    try {
      const html = emailCard(`<p>Hi,</p><p>The ${esc(a.title)} (${esc(a.reference)}) has been signed by everyone. A copy of the signed agreement, with its signing certificate, is attached for your records.</p><p>Welcome aboard, and thank you for choosing ${esc(brand.name)}.</p><p>${esc(sender.name)}<br>${esc(brand.legalName)}</p>`);
      const from = sender.gmailAddress ?? sender.email;
      await sendGmail(sender, {
        from,
        fromName: sender.name,
        to: signers.map((s) => s.email),
        cc: [from, ...ccEmailsOf(a)].filter((e, i, all) => all.indexOf(e) === i),
        subject: `Signed: ${a.title}`,
        html,
        text: htmlToText(html),
        attachments: [{ filename: pdfName(a), contentType: "application/pdf", data: pdf }],
      });
      await logEvent({ agreementId: id, event: "emailed", detail: `To ${signers.map((s) => s.email).join(", ")}${ccEmailsOf(a).length ? `; cc ${ccEmailsOf(a).join(", ")}` : ""}` });
    } catch (e) {
      await logEvent({ agreementId: id, event: "email_failed", detail: e instanceof Error ? e.message.slice(0, 200) : "Couldn't email the signed copy" });
    }
  }
}

/** Tell the sender the moment a signer first opens their link. */
export async function notifyOpened(agreementId: string, signerId: string, ip: string | null) {
  const loaded = await loadAgreement(agreementId);
  const signer = loaded?.signers.find((s) => s.id === signerId);
  if (!loaded || !signer) return;
  const { agreement: a, signers, sender } = loaded;
  if (!sender?.gmailRefreshToken) return;
  try {
    const from = sender.gmailAddress ?? sender.email;
    const signed = signers.filter((s) => s.signedAt).length;
    const html = emailCard(`<p><b>${esc(signer.name)}</b> (${esc(signer.email)}) just opened <b>${esc(a.title)}</b> (${esc(a.reference)}).</p>
<p style="color:#6b7280;font-size:12px">Opened ${esc(mt(signer.viewedAt ?? new Date()))}${ip ? ` · IP ${esc(ip)}` : ""} · ${signed} of ${signers.length} signed so far</p>
${button(`${appOrigin()}/agreements/${a.id}`, "Open in the CRM")}`);
    await sendGmail(sender, { from, fromName: brand.appName, to: [from], subject: `Opened: ${a.title} (${signer.name})`, html, text: htmlToText(html) });
  } catch {
    /* the audit trail still shows the open */
  }
}

/** Tell the sender a signer declined. */
export async function notifyDeclined(a: Agreement, signer: AgreementSigner, reason: string | null) {
  const sender = a.senderId ? await db.query.users.findFirst({ where: eq(schema.users.id, a.senderId) }) : null;
  await logNote(a, a.senderId, `Agreement declined: ${a.title}`, `<p>${esc(signer.name)} declined <a href="/agreements/${a.id}">${esc(a.title)}</a>${reason ? `: “${esc(reason)}”` : "."}</p>`);
  if (!sender?.gmailRefreshToken) return;
  try {
    const from = sender.gmailAddress ?? sender.email;
    const html = emailCard(`<p>${esc(signer.name)} (${esc(signer.email)}) declined to sign <b>${esc(a.title)}</b> (${esc(a.reference)}).</p>${reason ? `<p>Their reason: “${esc(reason)}”</p>` : ""}<p><a href="${appOrigin()}/agreements/${a.id}">Open it in the CRM</a></p>`);
    await sendGmail(sender, { from, fromName: brand.appName, to: [from], subject: `Declined: ${a.title} (${signer.name})`, html, text: htmlToText(html) });
  } catch {
    /* the note on the deal is enough */
  }
}

/** Agreements for a deal or contact, newest first, with how many have signed. */
export async function agreementsFor(where: { dealId?: string; contactId?: string }) {
  const cond = where.dealId ? eq(agreements.dealId, where.dealId) : where.contactId ? eq(agreements.contactId, where.contactId) : undefined;
  if (!cond) return [];
  const rows = await db
    .select({
      id: agreements.id,
      title: agreements.title,
      reference: agreements.reference,
      status: agreements.status,
      sentAt: agreements.sentAt,
      completedAt: agreements.completedAt,
      signers: sql<number>`(select count(*)::int from agreement_signers s where s.agreement_id = ${agreements.id})`,
      signed: sql<number>`(select count(*)::int from agreement_signers s where s.agreement_id = ${agreements.id} and s.signed_at is not null)`,
    })
    .from(agreements)
    .where(cond)
    .orderBy(desc(agreements.sentAt));
  return rows;
}

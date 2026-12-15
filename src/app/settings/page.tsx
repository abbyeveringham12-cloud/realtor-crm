import { brand } from "@brand";
import { headers } from "next/headers";
import { BookingSettingsForm } from "@/components/booking-settings-form";
import { ImportSignatureButton } from "@/components/import-signature";
import { bookingLinksOf } from "@/lib/booking-settings";
import { BookingLinkButtons } from "@/components/booking-link-buttons";
import { hasCalendarAccess, hasDriveAccess, hasGmailReadAccess } from "@/lib/gmail";
import { BackupSection } from "@/components/backup-section";
import { KEEP, backupUser, folderName, recentBackups } from "@/lib/backup";
import { RichHtml, RichText } from "@/components/rich-text";
import { disconnectGmail, saveEmailSignature } from "@/lib/actions";
import { currentUser, isAdmin } from "@/lib/session";
import { TeamSection, type TeamMember } from "@/components/team-section";
import { ProfileSection } from "@/components/profile-section";
import { QuoNumbersSection } from "@/components/quo-numbers-section";
import { FubImportSection } from "@/components/fub-import-section";
import { GmailHistorySection } from "@/components/gmail-history-section";
import { GmailExtensionSection } from "@/components/gmail-extension-section";
import { listQuoInboxes, quoConfigured, type QuoInbox } from "@/lib/quo-api";
import { isAdminEmail } from "@/auth.config";
import { db, schema } from "@/db";
import { and, desc, eq, gt, isNull, max, min } from "drizzle-orm";
import { CopyConnectorUrl } from "@/components/ai-assistants";
import { disconnectAiApp } from "@/lib/ai-actions";
import { appLabel } from "@/lib/oauth";
import { relative } from "@/lib/format";
import Link from "next/link";
import type { ReactNode } from "react";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ s?: string; gmail?: string; gmail_error?: string; link?: string }> }) {
  const { s, gmail, gmail_error, link } = await searchParams;
  const me = await currentUser();
  if (!me) return null;
  const connected = !!me.gmailRefreshToken;
  const calendarOk = hasCalendarAccess(me);
  const mailLogOk = hasGmailReadAccess(me);
  const allUsers = await db.query.users.findMany({ orderBy: (u, { asc }) => asc(u.createdAt) });
  const team: TeamMember[] = allUsers.map((u) => {
    const first = u.booking ? bookingLinksOf(u)[0]! : null;
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      admin: isAdminEmail(u.email),
      gmail: !!u.gmailRefreshToken,
      bookingLink: first?.enabled ? first.slug : null,
      joined: !!u.joinedAt,
    };
  });
  const links = bookingLinksOf(me);
  const linkIndex = Math.max(0, Math.min(links.length - 1, Number(link) || 0));
  const booking = links[linkIndex]!;
  const anyLive = links.some((l) => l.enabled && !l.paused);
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const bookingUrl = `${origin}/book/${booking.slug}`;
  const aiApps = await db
    .select({
      clientId: schema.oauthClients.id,
      name: schema.oauthClients.name,
      redirectUris: schema.oauthClients.redirectUris,
      since: min(schema.oauthTokens.createdAt),
      lastUsed: max(schema.oauthTokens.lastUsedAt),
    })
    .from(schema.oauthTokens)
    .innerJoin(schema.oauthClients, eq(schema.oauthTokens.clientId, schema.oauthClients.id))
    .where(and(eq(schema.oauthTokens.userId, me.id), isNull(schema.oauthTokens.revokedAt), gt(schema.oauthTokens.refreshExpiresAt, new Date())))
    .groupBy(schema.oauthClients.id)
    .orderBy(desc(max(schema.oauthTokens.createdAt)));
  const section = SECTIONS.some((x) => x.key === s) ? s : gmail || gmail_error ? "gmail" : link !== undefined ? "booking" : null;
  const photoUrl = me.photoData ? `/api/profile/photo/${me.id}?v=${me.updatedAt.getTime()}` : null;
  const status: Record<string, { text: string; on: boolean }> = {
    profile: me.passwordHash ? { text: "Google + password", on: true } : { text: "Google sign-in", on: true },
    gmail: connected ? { text: "Connected", on: true } : { text: "Not connected", on: false },
    signature: me.emailSignature ? { text: "Set", on: true } : { text: "Not set", on: false },
    team: { text: `${team.length} ${team.length === 1 ? "member" : "members"}`, on: true },
    booking: anyLive && calendarOk ? { text: "Live", on: true } : { text: "Off", on: false },
    ai: aiApps.length ? { text: `${aiApps.length} connected`, on: true } : { text: "None connected", on: false },
    texting: me.quoPhoneNumberId ? { text: "Your own number", on: true } : { text: "Main line", on: true },
    import: !isAdmin(me) ? { text: "Admins only", on: false } : process.env.FUB_API_KEY ? { text: "Ready", on: true } : { text: "Key missing", on: false },
  };
  const backups = isAdmin(me) ? await recentBackups() : [];
  const lastBackup = backups.find((b) => b.status === "done");
  const backupOwner = isAdmin(me) ? (hasDriveAccess(me) ? me : await backupUser()) : null;
  status.backup = !isAdmin(me)
    ? { text: "Admins only", on: false }
    : backups[0]?.status === "error"
      ? { text: "Last run failed", on: false }
      : lastBackup
        ? { text: `Last ${relative(lastBackup.startedAt)}`, on: true }
        : backupOwner
          ? { text: "Weekly", on: true }
          : { text: "Needs Drive", on: false };
  let inboxes: QuoInbox[] = [];
  let inboxError: string | null = null;
  if (section === "texting") {
    if (!quoConfigured()) inboxError = "Texting isn't set up yet: QUO_API_KEY is missing in Netlify.";
    else
      try {
        inboxes = await listQuoInboxes();
      } catch (e) {
        inboxError = e instanceof Error ? e.message : "Couldn't load the Quo numbers.";
      }
  }
  const textingMembers = allUsers.map((u) => ({
    id: u.id,
    name: u.name !== u.email ? u.name : u.email,
    quoPhoneNumberId: u.quoPhoneNumberId ?? null,
  }));

  if (!section) {
    return (
      <div className="mx-auto max-w-6xl space-y-4 p-4">
        <h1 className="text-[22px] font-bold">Admin</h1>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SECTIONS.map((x) => (
            <Link key={x.key} href={`/settings?s=${x.key}`} className="card group flex gap-3 p-4 hover:border-brand-500">
              {x.key === "profile" && photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoUrl} alt="" className="size-10 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">{x.icon}</span>
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-xs uppercase tracking-wide text-slate-500">{x.label}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${status[x.key]!.on ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-600"}`}>
                    {status[x.key]!.text}
                  </span>
                </span>
                <span className="mt-1 block text-sm text-slate-700">{x.blurb}</span>
              </span>
            </Link>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <Link href="/settings" className="inline-block text-sm text-brand-700 hover:underline">
        &larr; All settings
      </Link>

      {section === "profile" && (
        <ProfileSection
          profile={{ id: me.id, name: me.name, email: me.email, phone: me.phone, timeZone: me.timeZone, photoUrl, hasPassword: !!me.passwordHash }}
        />
      )}

      {section === "gmail" && (
        <section className="card space-y-3 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-semibold">Gmail</h2>
              <p className="text-sm text-slate-600">Send emails from contact and deal records through your own Gmail. Sent emails appear in your Gmail Sent folder and on the record. Emails you send or receive in Gmail itself are logged on the matching contact too.</p>
            </div>
            {connected ? (
              <span className="shrink-0 rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700">Connected</span>
            ) : (
              <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">Not connected</span>
            )}
          </div>
          {gmail === "connected" && <p className="rounded bg-brand-50 p-2 text-sm text-brand-700">Gmail connected. You can send emails from any contact or deal.</p>}
          {connected && !mailLogOk && (
            <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">
              To log emails you send or receive in Gmail itself, <a href="/api/gmail/connect" className="font-medium underline">Reconnect Google</a> and allow the CRM to read your email.
            </p>
          )}
          {gmail_error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">Couldn&apos;t connect Gmail: {gmail_error}</p>}
          {connected ? (
            <div className="flex items-center gap-3 text-sm">
              <span>Sending as <b>{me.gmailAddress}</b></span>
              <a href="/api/gmail/connect" className="text-brand-700 hover:underline">Reconnect</a>
              <form action={disconnectGmail} className="ml-auto">
                <button className="btn-danger">Disconnect</button>
              </form>
            </div>
          ) : (
            <a href="/api/gmail/connect" className="btn-primary rounded-full px-5 py-2">Connect Gmail</a>
          )}
        </section>
      )}
      {section === "gmail" && <GmailExtensionSection hasKey={!!me.extensionKeyHash} crmUrl={origin} />}

      {section === "signature" && (
        <section className="card space-y-3 p-5">
          <div>
            <h2 className="font-semibold">Email signature</h2>
            <p className="text-sm text-slate-600">Added to the bottom of emails you send from the CRM. The easiest way is to import the one you already use in Gmail.</p>
          </div>
          {connected && <ImportSignatureButton />}
          {me.emailSignature && (
            <div>
              <p className="label">Preview (how it looks in sent emails)</p>
              <div className="rounded-md border border-slate-200 bg-white p-4" style={{ fontFamily: "Arial, Helvetica, sans-serif", fontSize: 14 }}>
                <RichHtml html={me.emailSignature} className="email-html" />
              </div>
            </div>
          )}
          <details>
            <summary className="cursor-pointer text-sm text-brand-700">Edit or paste a signature by hand</summary>
            <form action={saveEmailSignature} className="mt-3 space-y-3">
              <div className="rounded-md border border-slate-300 px-3 py-2">
                <RichText key={me.emailSignature ?? ""} name="signature" initialHtml={me.emailSignature} placeholder="Your name, title, phone, website…" minHeight={120} className="email-html" />
              </div>
              <button className="btn-primary">Save signature</button>
            </form>
          </details>
        </section>
      )}

      {section === "ai" && (
        <section id="ai" className="card space-y-3 p-5">
          <div>
            <h2 className="font-semibold">AI assistants</h2>
            <p className="text-sm text-slate-600">
              Talk to the CRM from Claude, ChatGPT or Gemini: look people up, add notes, create tasks and deals, move deals along. Add this link as a
              custom connector in the app, then sign in with your CRM Google account when it asks. It works as you, so everything it does shows up
              under your name. It can&apos;t send emails or texts or delete anything.
            </p>
          </div>
          <CopyConnectorUrl url={`${origin}/api/mcp`} />
          <details className="text-sm text-slate-600">
            <summary className="cursor-pointer text-brand-700">Where to paste it</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                <b>Claude</b> (claude.ai or the Claude app): Settings, Connectors, Add custom connector. Name it {brand.appName}, paste the link, then Connect.
              </li>
              <li>
                <b>ChatGPT</b> (paid plans, on chatgpt.com): Settings, Apps &amp; Connectors, Advanced settings, turn on Developer mode. Then Create, paste the
                link, choose OAuth, and Connect.
              </li>
              <li>
                <b>Gemini</b> (gemini.google.com, where Google offers custom apps): Settings, Connected Apps, Add a custom app, paste the link, then Next.
              </li>
            </ul>
          </details>
          {aiApps.length > 0 ? (
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 text-sm">
              {aiApps.map((a) => (
                <li key={a.clientId} className="flex items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{appLabel(a)}</p>
                    <p className="text-xs text-slate-500">
                      Connected {relative(a.since)}
                      {a.lastUsed ? ` · last used ${relative(a.lastUsed)}` : ""}
                    </p>
                  </div>
                  <form action={disconnectAiApp.bind(null, a.clientId)}>
                    <button className="btn-danger">Disconnect</button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No AI assistants connected to your account yet.</p>
          )}
        </section>
      )}

      {section === "texting" && (
        <section id="texting" className="card space-y-3 p-5">
          <div>
            <h2 className="font-semibold">Texting (Quo)</h2>
            <p className="text-sm text-slate-600">
              Pick the Quo number each person texts from. Texts and templates you send from the CRM go out from your number, and texts that come in on
              it are logged under your name. Anyone can change their own number; admins can change anyone&apos;s.
            </p>
          </div>
          {inboxError ? (
            <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">{inboxError}</p>
          ) : (
            <QuoNumbersSection members={textingMembers} inboxes={inboxes} meId={me.id} canManage={isAdmin(me)} />
          )}
        </section>
      )}

      {section === "team" && (
        <section id="team" className="card space-y-3 p-5">
          <div>
            <h2 className="font-semibold">Team</h2>
            <p className="text-sm text-slate-600">
              Everyone here sees all CRM data. Each person connects their own Gmail and sets up their own booking page in Settings. Admins can invite
              people (they get an email with a sign-in link and sign in with that Google account) and remove them.
            </p>
          </div>
          <TeamSection members={team} meId={me.id} canManage={isAdmin(me)} />
        </section>
      )}

      {section === "booking" && (
        <section id="booking" className="card space-y-4 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-semibold">Booking page</h2>
              <p className="text-sm text-slate-600">
                A public page where people pick a time with you. Each booking adds a Google Meet event to your calendar, creates or updates the contact
                with their answers, moves their deal to Appointment Scheduled (or opens one), and emails you and the guest. You can have more than one
                link (for example a different meeting length or purpose). They all check the same Google Calendar, so nobody can book a time
                that&apos;s already taken.
              </p>
            </div>
            {anyLive && calendarOk ? (
              <span className="shrink-0 rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700">Live</span>
            ) : (
              <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">Off</span>
            )}
          </div>
          {!calendarOk && (
            <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">
              The booking page needs permission to see your Google Calendar and add meetings to it.{" "}
              <a href={`/api/gmail/connect?back=${encodeURIComponent("/settings?s=booking")}`} className="font-medium underline">{connected ? "Reconnect Google" : "Connect Google"}</a> and allow Calendar on
              Google&apos;s screen.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
            {links.map((l, i) => (
              <a
                key={i}
                href={`/settings?s=booking&link=${i}`}
                className={`rounded-full px-3 py-1 text-sm ${i === linkIndex ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
              >
                /book/{l.slug}
                <span className={`ml-1.5 text-xs ${i === linkIndex ? "text-white/80" : l.paused ? "text-amber-700" : l.enabled ? "text-brand-700" : "text-slate-400"}`}>{!l.enabled ? "off" : l.paused ? "paused" : "on"}</span>
              </a>
            ))}
            <BookingLinkButtons index={linkIndex} canDelete={linkIndex > 0} canAdd={!!me.booking} paused={me.booking && booking.enabled ? !!booking.paused : null} />
          </div>
          {booking.enabled && booking.paused && (
            <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">
              This link is paused. Visitors see &ldquo;Bookings are paused&rdquo; and can&apos;t book until you click Resume bookings.
            </p>
          )}
          {booking.enabled && (
            <p className="text-sm">
              This link: <a href={bookingUrl} target="_blank" className="font-medium text-brand-700 hover:underline">{bookingUrl}</a>
            </p>
          )}
          <BookingSettingsForm key={linkIndex} settings={booking} index={linkIndex} />
        </section>
      )}

      {section === "import" &&
        (isAdmin(me) ? (
          <>
            <FubImportSection ready={!!process.env.FUB_API_KEY} />
            <GmailHistorySection ready={mailLogOk} />
          </>
        ) : <p className="card p-5 text-sm text-slate-600">Only an admin can import data.</p>)}

      {section === "backup" &&
        (isAdmin(me) ? (
          <BackupSection
            ready={!!backupOwner}
            owner={backupOwner?.email ?? null}
            folder={folderName()}
            keep={KEEP}
            rows={backups.map((b) => ({ ...b, startedAt: b.startedAt.toISOString() }))}
          />
        ) : <p className="card p-5 text-sm text-slate-600">Only an admin can manage backups.</p>)}
    </div>
  );
}

const SECTIONS: { key: string; label: string; blurb: string; icon: ReactNode }[] = [
  {
    key: "profile",
    label: "Profile",
    blurb: "Your name, phone, time zone, photo and password.",
    icon: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>,
  },
  {
    key: "gmail",
    label: "Gmail",
    blurb: "Send and log emails through your own Gmail.",
    icon: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>,
  },
  {
    key: "signature",
    label: "Email signature",
    blurb: "The sign-off added to emails you send.",
    icon: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 20h16" /><path d="M14.5 4.5a2.1 2.1 0 0 1 3 3L8 17l-4 1 1-4 9.5-9.5Z" /></svg>,
  },
  {
    key: "team",
    label: "Team",
    blurb: "Who can sign in, invites and admins.",
    icon: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14a6.5 6.5 0 0 1 3 6" /></svg>,
  },
  {
    key: "texting",
    label: "Texting (Quo)",
    blurb: "The Quo number each person texts from.",
    icon: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /><path d="M8.5 11h.01M12 11h.01M15.5 11h.01" /></svg>,
  },
  {
    key: "booking",
    label: "Booking page",
    blurb: "Your public links for people to book a meeting.",
    icon: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4M9 15l2 2 4-4" /></svg>,
  },
  {
    key: "ai",
    label: "AI assistants",
    blurb: "Use the CRM from Claude, ChatGPT or Gemini.",
    icon: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /><path d="M12 8l1.2 2.8L16 12l-2.8 1.2L12 16l-1.2-2.8L8 12l2.8-1.2Z" /></svg>,
  },
  {
    key: "import",
    label: "Import from Follow Up Boss",
    blurb: "Copy people, deals, notes, calls, texts and email history over.",
    icon: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></svg>,
  },
  {
    key: "backup",
    label: "Backups",
    blurb: "Weekly copy of all CRM data in Google Drive.",
    icon: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 18a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.6 1.5A4 4 0 0 1 17.5 18" /><path d="M12 12v8" /><path d="m9 15 3-3 3 3" /></svg>,
  },
];

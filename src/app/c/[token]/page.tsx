import { BrandMark } from "@/components/brand-mark";
import { APP_TIME_ZONE } from "@/lib/format";
import { brand } from "@brand";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ConfidentialView, PasscodeGate } from "@/components/confidential-view";
import { confidentialByToken, cookieUnlocks, isExpired, maskedPhone, recordView, unlockCookieName } from "@/lib/confidential";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `Confidential email | ${brand.name}`, robots: { index: false, follow: false } };

const fmt = (d: Date) =>
  d.toLocaleDateString("en-US", { timeZone: APP_TIME_ZONE, weekday: "short", month: "short", day: "numeric", year: "numeric" });

/** Public page for an email sent in confidential mode. No CRM login; the random token in the link is the key. */
export default async function ConfidentialPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await confidentialByToken(token);
  if (!row) return <Shell><Notice title="This link isn't valid" text="Check that you used the whole link from the email, or contact the sender." /></Shell>;
  if (isExpired(row)) {
    return (
      <Shell>
        <Notice
          title={row.revokedAt ? "Access to this email was removed" : "This email has expired"}
          text={`${row.senderName} sent this message in confidential mode, so it can only be viewed for a limited time. Contact them if you still need it.`}
        />
      </Shell>
    );
  }
  if (row.passcodePhone && !cookieUnlocks(row.id, (await cookies()).get(unlockCookieName(row.id))?.value)) {
    return (
      <Shell>
        <PasscodeGate token={token} sender={row.senderName} phone={maskedPhone(row.passcodePhone)} />
      </Shell>
    );
  }
  await recordView(row);
  return (
    <Shell>
      <ConfidentialView sender={row.senderName} subject={row.subject} html={row.html} expires={fmt(row.expiresAt)} />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-50">
      <header className="bg-nav">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-4">
          <span className="font-bold text-white"><BrandMark imgClass="size-8" /></span>
          <span className="ml-auto rounded-full bg-white/10 px-3 py-1 text-xs text-brand-sky">🔒 Confidential</span>
        </div>
        <div className="h-1 bg-brand-pink" />
      </header>
      {children}
    </div>
  );
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <div className="card p-8 text-center">
        <h1 className="text-lg font-semibold text-brand-700">{title}</h1>
        <p className="mt-2 text-sm text-slate-600">{text}</p>
      </div>
    </div>
  );
}

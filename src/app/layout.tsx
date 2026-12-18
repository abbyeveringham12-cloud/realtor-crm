import type { Metadata, Viewport } from "next";
import { AppShell } from "@/components/app-shell";
import { auth, authDisabled, signOut } from "@/auth";
import { brand } from "@brand";
import { Nav } from "@/components/nav";
import { appleWebApp, viewport as appViewport } from "@/lib/pwa";
import { currentUser } from "@/lib/session";
import "./globals.css";

export const dynamic = "force-dynamic";

export const viewport: Viewport = appViewport;

export const metadata: Metadata = { title: brand.appName, applicationName: brand.appName, appleWebApp };

/** Signed in with Google, but their CRM account was removed (or never invited): show nothing from the CRM. */
async function NoAccess({ problem }: { problem: string | null }) {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="card w-full max-w-sm p-8 text-center">
        {problem ? (
          <>
            <p className="text-sm text-slate-600">{brand.appName} couldn&apos;t load your account. This is a problem on our side, not with your Google account.</p>
            <p className="mt-3 break-words rounded bg-slate-50 p-2 text-left font-mono text-xs text-slate-500">{problem}</p>
          </>
        ) : (
          <p className="text-sm text-slate-600">This Google account doesn&apos;t have access to {brand.appName}. Ask an admin to invite you.</p>
        )}
        <form
          className="mt-6"
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/signin" });
          }}
        >
          <button className="btn-primary w-full">Sign out</button>
        </form>
      </div>
    </div>
  );
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const signedIn = authDisabled || !!(await auth())?.user;
  // A database error is shown as such (not as "no access"), so a broken update is obvious.
  let problem: string | null = null;
  const me = signedIn
    ? await currentUser().catch((e) => {
        console.error("[currentUser]", e);
        const err = (e as { cause?: unknown })?.cause ?? e; // drizzle wraps the Postgres error in `cause`
        problem = (err instanceof Error ? err.message : String(err)).replace(/postgres(ql)?:\/\/[^\s]+/g, "[database]").slice(0, 300);
        return null;
      })
    : null;
  const blocked = !authDisabled && signedIn && !me;
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href={`https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700${brand.font && brand.font !== "Inter" ? `&family=${encodeURIComponent(brand.font)}:wght@400;500;600;700` : ""}&display=swap`} rel="stylesheet" />
        {/* Brand colours and font from brand.config.ts */}
        <style dangerouslySetInnerHTML={{ __html: brandCss() }} />
      </head>
      <body>
        {blocked ? (
          <NoAccess problem={problem} />
        ) : (
          <>
            <Nav />
            <main>{children}</main>
            <AppShell />
          </>
        )}
      </body>
    </html>
  );
}

/** CSS variables for the colours and font in brand.config.ts (they override the defaults in globals.css). */
function brandCss() {
  const c = brand.colors;
  const safe = (v: string) => v.replace(/[^#a-zA-Z0-9 ,.()%-]/g, "");
  const font = safe(brand.font || "Inter");
  return `:root{--color-brand-50:${safe(c.lightest)};--color-brand-100:${safe(c.lightest)};--color-brand-200:${safe(c.light)};--color-brand-500:${safe(c.primary)};--color-brand-600:${safe(c.primary)};--color-brand-700:${safe(c.dark)};--color-brand-sky:${safe(c.light)};--color-brand-pink:${safe(c.accent)};--color-brand-navy:${safe(c.dark)};--color-nav:${safe(c.nav)};--font-sans:"${font}",ui-sans-serif,system-ui,sans-serif;}`;
}

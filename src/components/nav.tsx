import { brand } from "@brand";
import { BrandMark } from "./brand-mark";
import Link from "next/link";
import { auth, authDisabled, signOut } from "@/auth";
import { currentUser } from "@/lib/session";
import { MobileMenu, NavLinks } from "./nav-links";

export async function Nav() {
  const session = authDisabled ? null : await auth();
  if (!authDisabled && !session?.user) return null;
  const me = await currentUser();
  const initials = (me?.name && me.name !== me.email ? me.name : me?.email ?? "?")
    .split(/[\s@.]+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const avatar = me && (
    <Link href="/settings?s=profile" title="Your profile" className="shrink-0">
      {me.photoData ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/profile/photo/${me.id}?v=${me.updatedAt.getTime()}`} alt="Your profile" className="size-7 rounded-full object-cover ring-1 ring-white/40" />
      ) : (
        <span className="flex size-7 items-center justify-center rounded-full bg-brand-sky text-xs font-semibold text-brand-navy">{initials}</span>
      )}
    </Link>
  );
  const signOutAction = async () => {
    "use server";
    await signOut({ redirectTo: "/signin" });
  };
  const logo = (
    <Link href="/" className="flex shrink-0 items-center gap-1.5 font-semibold text-white" aria-label={`${brand.appName} home`}>
      <BrandMark imgClass="size-9" />
    </Link>
  );
  return (
    <header className="sticky top-0 z-30 bg-nav text-slate-200">
      {/* Desktop */}
      <div className="hidden h-12 items-center gap-6 px-4 md:flex">
        {logo}
        <NavLinks />
        <form action="/search" className="ml-auto w-full max-w-xs">
          <input
            name="q"
            placeholder="Search contacts and deals"
            className="w-full rounded-md border border-white/20 bg-white/10 px-3 py-1 text-sm text-white placeholder:text-brand-sky/70 outline-none focus:border-brand-sky"
          />
        </form>
        {avatar}
        {session?.user && (
          <form action={signOutAction}>
            <button className="text-xs text-brand-sky/80 hover:text-white" title={session.user.email ?? ""}>
              Sign out
            </button>
          </form>
        )}
      </div>
      {/* Phone: logo and a Menu button that opens the full menu */}
      <div className="flex h-14 items-center px-4 md:hidden">
        <Link href="/" className="flex shrink-0 items-center gap-2 text-lg font-semibold text-white" aria-label={`${brand.appName} home`}>
          <BrandMark imgClass="size-10" />
        </Link>
        <span className="ml-auto pl-3">{avatar}</span>
        <MobileMenu
          email={session?.user?.email}
          signOut={
            session?.user ? (
              <form action={signOutAction}>
                <button className="flex items-center gap-3 text-lg font-semibold text-white">
                  <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M8 4H4v12h4M12 6l4 4-4 4M16 10H8" /></svg>
                  Sign out
                </button>
              </form>
            ) : undefined
          }
        />
      </div>
    </header>
  );
}

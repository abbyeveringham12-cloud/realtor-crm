import { brand } from "@brand";
import { BrandMark } from "./brand-mark";
import Link from "next/link";
import { auth, authDisabled, signOut } from "@/auth";
import { currentUser } from "@/lib/session";
import { GlobalSearch } from "./global-search";
import { MobileMenu, NavLinks } from "./nav-links";
import { Icon, type IconName } from "./nav-icons";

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
      {me.photoData || me.googlePhotoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={me.photoData ? `/api/profile/photo/${me.id}?v=${me.updatedAt.getTime()}` : me.googlePhotoUrl!} referrerPolicy="no-referrer" alt="Your profile" className="size-8 rounded-full object-cover ring-2 ring-white/30" />
      ) : (
        <span className="flex size-8 items-center justify-center rounded-full bg-brand-pink text-xs font-bold text-brand-navy">{initials}</span>
      )}
    </Link>
  );
  const signOutAction = async () => {
    "use server";
    await signOut({ redirectTo: "/signin" });
  };
  const logo = (
    <Link href="/" className="mr-2 flex shrink-0 items-center gap-2 font-bold text-white" aria-label={`${brand.appName} home`}>
      <BrandMark imgClass="size-8 rounded-lg" textClass="hidden 2xl:inline text-[15px]" />
    </Link>
  );
  const quick = (href: string, title: string, icon: IconName) => (
    <Link
      href={href}
      title={title}
      aria-label={title}
      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/12 text-white transition-colors hover:bg-brand-600"
    >
      <Icon name={icon} />
    </Link>
  );
  return (
    <header className="sticky top-0 z-30 bg-nav pt-[env(safe-area-inset-top)] text-slate-200 shadow-[0_1px_0_rgba(0,0,0,0.25)]">
      {/* Desktop */}
      <div className="hidden h-12 items-stretch gap-1 px-3 md:flex">
        <div className="flex items-center">{logo}</div>
        <NavLinks />
        <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-3">
          <div className="w-44 lg:w-56">
            <GlobalSearch variant="desktop" />
          </div>
          <span className="ml-1.5 flex items-center gap-1.5">
            {quick("/contacts/new", "Add person", "plus")}
            {quick("/inbox", "Inbox", "inbox")}
            {quick("/tasks", "Tasks", "clock")}
          </span>
          <span className="ml-1.5">{avatar}</span>
          {session?.user && (
            <form action={signOutAction}>
              <button className="ml-1 whitespace-nowrap text-xs text-white/60 hover:text-white" title={session.user.email ?? ""}>
                Sign out
              </button>
            </form>
          )}
        </div>
      </div>
      {/* Phone: logo and a Menu button that opens the full menu */}
      <div className="flex h-14 items-center px-4 md:hidden">
        <Link href="/" className="flex shrink-0 items-center gap-2 text-lg font-semibold text-white" aria-label={`${brand.appName} home`}>
          <BrandMark imgClass="size-9 rounded-lg" textClass="text-base font-bold" />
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

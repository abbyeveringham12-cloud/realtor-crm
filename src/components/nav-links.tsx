"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { useState } from "react";
import { useOutsideClose } from "./menu";

type NavItem = { href: string; label: string; external?: boolean; children?: { href: string; label: string }[] };

/** External links open in a new tab so the CRM stays open behind them. */
const ext = (l: NavItem) => (l.external ? { target: "_blank", rel: "noopener noreferrer" } : {});

const links: NavItem[] = [
  { href: "/", label: "Dashboard" },
  { href: "/contacts", label: "Contacts" },
  {
    href: "/deals",
    label: "Deals",
    children: [
      { href: "/deals", label: "All deals" },
      { href: "/deals/won", label: "Won deals" },
    ],
  },
  { href: "/tasks", label: "Tasks" },
  {
    href: "/agreements",
    label: "Agreements",
    children: [
      { href: "/agreements", label: "All agreements" },
      { href: "/agreements/templates", label: "Agreement templates" },
    ],
  },
  {
    href: "/templates",
    label: "Templates",
    children: [
      { href: "/templates/email", label: "Emails" },
      { href: "/templates/sms", label: "Texts" },
      { href: "/templates/sequences", label: "Sequences" },
    ],
  },
  { href: "/settings", label: "Settings" },
];

const itemClass = (active: boolean) =>
  clsx("flex items-center gap-1 whitespace-nowrap border-b-2 px-3 font-semibold", active ? "border-brand-pink text-white" : "border-transparent text-brand-sky/80 hover:text-white");

export function NavLinks() {
  const path = usePathname();
  return (
    <nav className="flex h-full items-stretch gap-1 text-sm">
      {links.map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        if (l.children) return <NavDropdown key={l.href} item={l} active={active} />;
        return (
          <Link key={l.href} href={l.href} {...ext(l)} className={itemClass(active)}>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}

function NavDropdown({ item, active }: { item: NavItem; active: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  return (
    <div ref={ref} className="relative flex items-stretch">
      <button type="button" onClick={() => setOpen((o) => !o)} className={itemClass(active)} aria-expanded={open}>
        {item.label}
        <svg viewBox="0 0 10 6" className="size-2 fill-current" aria-hidden><path d="M0 0h10L5 6z" /></svg>
      </button>
      {open && (
        <div className="absolute left-0 top-full z-40 mt-1 w-52 rounded-xl border border-slate-200 bg-white py-1 text-slate-800 shadow-lg">
          {item.children!.map((c) => (
            <Link key={c.href} href={c.href} onClick={() => setOpen(false)} className="block px-4 py-2 text-sm hover:bg-slate-100">
              {c.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Phone header menu: a "Menu" button that drops a full-width panel down under the header,
 * listing every page (sub-pages indented under their parent), the search box and sign out.
 */
export function MobileMenu({ signOut, email }: { signOut?: React.ReactNode; email?: string | null }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  // Close when a page is picked.
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    setLastPath(path);
    setOpen(false);
  }
  const isActive = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 py-2 pl-3 text-sm font-semibold text-white"
        aria-expanded={open}
      >
        {open ? (
          <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M5 5l10 10M15 5L5 15" /></svg>
        ) : (
          <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M3 7h14M3 13h14" /></svg>
        )}
        {open ? "Close" : "Menu"}
      </button>
      {open && (
        <div className="fixed inset-x-0 bottom-0 top-14 z-40 overflow-y-auto bg-nav text-white">
          <form action="/search" className="border-b border-white/15 bg-brand-600 px-4 py-3">
            <input
              name="q"
              placeholder="Search contacts and deals"
              className="w-full rounded-full border border-white/30 bg-nav px-4 py-2 text-base text-white placeholder:text-brand-sky/70 outline-none focus:border-brand-sky"
            />
          </form>
          <nav className="py-2">
            {links.map((l) =>
              l.children ? (
                <div key={l.href} className="border-y border-white/10 bg-white/5 py-1">
                  <div className="px-5 pb-1 pt-3 text-lg font-semibold">{l.label}</div>
                  {l.children.map((c) => (
                    <Link
                      key={c.href}
                      href={c.href}
                      className={clsx("block px-8 py-2.5 text-base font-semibold", isActive(c.href) ? "text-brand-pink" : "text-brand-sky")}
                    >
                      {c.label}
                    </Link>
                  ))}
                </div>
              ) : (
                <Link
                  key={l.href}
                  href={l.href}
                  {...ext(l)}
                  className={clsx("block px-5 py-3 text-lg font-semibold", isActive(l.href) ? "text-brand-pink" : "text-white")}
                >
                  {l.label}
                </Link>
              ),
            )}
          </nav>
          {signOut && (
            <div className="border-t border-white/15 px-5 py-4">
              {signOut}
              {email && <p className="mt-1 text-xs text-brand-sky/70">{email}</p>}
            </div>
          )}
        </div>
      )}
    </>
  );
}

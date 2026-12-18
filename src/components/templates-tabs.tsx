import clsx from "clsx";
import Link from "next/link";

const TABS = [
  { key: "email", label: "Emails" },
  { key: "sms", label: "Texts" },
  { key: "sequences", label: "Sequences" },
  { key: "automations", label: "Automations" },
] as const;

/** Emails / Texts / Sequences / Automations switch at the top of the Templates pages. */
export function TemplatesTabs({ current }: { current: string }) {
  return (
    <div className="flex rounded-full border border-slate-300 bg-white p-0.5 text-sm">
      {TABS.map((t) => (
        <Link key={t.key} href={`/templates/${t.key}`} className={clsx("rounded-full px-3 py-1", t.key === current ? "bg-brand-navy text-white" : "text-slate-600 hover:text-slate-900")}>
          {t.label}
        </Link>
      ))}
    </div>
  );
}

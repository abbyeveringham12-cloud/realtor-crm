import { brand } from "@brand";

/** The company name and logo from brand.config.ts, as used in the top bar and on sign-in/public pages. */
export function BrandMark({ imgClass = "size-9", textClass = "" }: { imgClass?: string; textClass?: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      {brand.headerText && <span className={`tracking-wide ${textClass}`}>{brand.headerText}</span>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {brand.logo && <img src={brand.logo} alt={brand.headerText ? "" : brand.name} className={`${imgClass} object-contain`} />}
    </span>
  );
}

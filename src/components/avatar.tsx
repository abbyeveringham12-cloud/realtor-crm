"use client";

import { useState } from "react";
import { avatarColor, initials } from "@/lib/format";

/**
 * Round person picture: their photo when there is one (profile photo, Google picture or Gravatar),
 * otherwise coloured initials. A photo that fails to load falls back to initials.
 */
export function Avatar({ name, src, size = 28, className = "", title }: { name: string; src?: string | null; size?: number; className?: string; title?: string }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.36)) };
  if (src && !failed)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" title={title ?? name} onError={() => setFailed(true)} referrerPolicy="no-referrer" className={`shrink-0 rounded-full object-cover ${className}`} style={style} />
    );
  return (
    <span title={title ?? name} className={`flex shrink-0 items-center justify-center rounded-full font-bold text-white ${className}`} style={{ ...style, background: avatarColor(name) }}>
      {initials(name)}
    </span>
  );
}

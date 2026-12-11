import { createHash } from "node:crypto";

/**
 * Picture for a contact's email: their Gravatar (used by many Google and WordPress accounts).
 * d=404 makes it fail when there's none, so the Avatar component shows initials instead.
 * Google doesn't offer profile photos by email address, so a Google-only picture can't be looked up.
 */
export function emailAvatarUrl(email: string | null | undefined, size = 80) {
  const e = email?.trim().toLowerCase();
  if (!e) return null;
  return `https://www.gravatar.com/avatar/${createHash("sha256").update(e).digest("hex")}?s=${size}&d=404`;
}

/** Team member picture: uploaded profile photo first, then their Google sign-in picture. */
export function userAvatarUrl(u: { id: string; photoData?: string | null; hasPhoto?: boolean | null; googlePhotoUrl?: string | null; updatedAt?: Date | string | null }) {
  if (u.photoData || u.hasPhoto) return `/api/profile/photo/${u.id}${u.updatedAt ? `?v=${new Date(u.updatedAt).getTime()}` : ""}`;
  return u.googlePhotoUrl ?? null;
}

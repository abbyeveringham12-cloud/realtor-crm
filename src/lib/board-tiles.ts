import type { BoardTile } from "@/components/board";
import { emailAvatarUrl, userAvatarUrl } from "@/lib/avatar-url";
import { fullName } from "@/lib/format";
import type { BoardDeal } from "@/lib/queries";

const iso = (v: Date | string | null) => (v ? new Date(v).toISOString() : null);

/** Board deals → serialisable tiles, with the people and team avatars each card shows. */
export function toBoardTiles(deals: BoardDeal[]): BoardTile[] {
  return deals.map((d) => {
    const people: BoardTile["people"] = [];
    if (d.contactFirst || d.contactLast || d.contactEmail)
      people.push({ name: fullName({ firstName: d.contactFirst, lastName: d.contactLast, email: d.contactEmail }), src: emailAvatarUrl(d.contactEmail) });
    for (const p of d.extraPeople ?? []) people.push({ name: fullName(p), src: emailAvatarUrl(p.email) });
    return {
      ...d,
      stageEnteredAt: iso(d.stageEnteredAt)!,
      createdAt: iso(d.createdAt)!,
      lastContacted: iso(d.lastContacted),
      nextTaskDue: iso(d.nextTaskDue),
      closeDate: iso(d.closeDate),
      ownerUpdatedAt: undefined,
      extraPeople: undefined,
      people,
      owner:
        d.ownerId && d.ownerName
          ? { name: d.ownerName, src: userAvatarUrl({ id: d.ownerId, hasPhoto: d.ownerHasPhoto, googlePhotoUrl: d.ownerGooglePhoto, updatedAt: d.ownerUpdatedAt }) }
          : null,
    };
  });
}

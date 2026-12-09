/**
 * Default Quo number texts go out from (E.164, e.g. +15555555555) unless another one is picked.
 * Set QUO_DEFAULT_FROM in the environment; blank means "the first Quo number on the account".
 */
export const DEFAULT_QUO_FROM = process.env.QUO_DEFAULT_FROM?.trim() || "";

const digits = (n: string) => n.replace(/\D/g, "");

/**
 * The inbox to text from: the person's own Quo number (Settings > Texting) if set and still in Quo,
 * else the main number, else the last one used, else the first.
 */
export function pickDefaultInbox<T extends { id: string; number: string }>(inboxes: T[], lastId?: string | null, ownId?: string | null): T | undefined {
  return (
    (ownId ? inboxes.find((i) => i.id === ownId) : undefined) ??
    inboxes.find((i) => digits(i.number) === digits(DEFAULT_QUO_FROM)) ??
    inboxes.find((i) => i.id === lastId) ??
    inboxes[0]
  );
}

import type { QuoMessage } from "@/lib/quo";

/** Quo (OpenPhone) REST API, for sending texts. Needs QUO_API_KEY (Quo: Settings > API). */
const API = process.env.QUO_API_BASE || "https://api.openphone.com/v1";

export const quoConfigured = () => !!process.env.QUO_API_KEY;

async function quo<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = process.env.QUO_API_KEY;
  if (!key) throw new Error("Texting isn't set up yet: add QUO_API_KEY in Netlify.");
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: key, "Content-Type": "application/json", ...init.headers },
    cache: "no-store",
  });
  if (!res.ok) {
    let detail = "";
    try {
      const j = (await res.json()) as { message?: string; errors?: { message?: string }[] };
      detail = j.message ?? j.errors?.[0]?.message ?? "";
    } catch {}
    if (res.status === 401) throw new Error("Quo rejected the API key. Check QUO_API_KEY in Netlify.");
    throw new Error(`Quo couldn't send this text${detail ? `: ${detail}` : ` (error ${res.status})`}`);
  }
  return res.json() as Promise<T>;
}

export type QuoInbox = { id: string; number: string; name: string | null; users: string[] };

export async function listQuoInboxes(): Promise<QuoInbox[]> {
  const { data } = await quo<{
    data: { id: string; number: string; name?: string | null; users?: { firstName?: string | null; lastName?: string | null; email?: string | null }[] }[];
  }>("/phone-numbers");
  return data.map((p) => ({
    id: p.id,
    number: p.number,
    name: p.name ?? null,
    users: (p.users ?? []).map((u) => [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "").filter(Boolean),
  }));
}

/** Send one text. `from` is a Quo phone number id (PN...) or E.164 number; `to` is E.164. */
export async function sendQuoText(opts: { from: string; to: string; content: string }): Promise<QuoMessage> {
  const { data } = await quo<{
    data: {
      id: string;
      from: string;
      to: string[];
      text?: string;
      content?: string;
      status?: string;
      createdAt?: string;
      phoneNumberId?: string;
      userId?: string;
    };
  }>("/messages", { method: "POST", body: JSON.stringify({ content: opts.content, from: opts.from, to: [opts.to] }) });
  return {
    id: data.id,
    from: data.from,
    to: data.to?.length ? data.to : [opts.to],
    direction: "outgoing",
    text: data.text ?? data.content ?? opts.content,
    status: data.status ?? "queued",
    createdAt: data.createdAt ?? new Date().toISOString(),
    phoneNumberId: data.phoneNumberId ?? (opts.from.startsWith("PN") ? opts.from : null),
    userId: data.userId ?? null,
  };
}

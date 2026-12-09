"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { syncGmailFor, syncQuoCallsFor } from "@/lib/actions";

/** Fetches the contact's latest Quo calls and Gmail emails in the background and refreshes the timeline if any came in. */
export function QuoCallSync({ contactId }: { contactId: string | null }) {
  const router = useRouter();
  const ran = useRef<string | null>(null);
  useEffect(() => {
    if (!contactId || ran.current === contactId) return;
    ran.current = contactId;
    Promise.all([syncQuoCallsFor(contactId).catch(() => ({ synced: 0 })), syncGmailFor(contactId).catch(() => ({ logged: 0 }))])
      .then(([calls, mail]) => (calls.synced > 0 || mail.logged > 0) && router.refresh())
      .catch(() => {});
  }, [contactId, router]);
  return null;
}

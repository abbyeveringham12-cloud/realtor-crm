import type { MergeValues } from "@/lib/merge-fields";

/** What the activity composers need to know about the record they're on and the people in the CRM. */
export type RecordContext = {
  me: { id: string; name: string };
  users: { id: string; name: string }[];
  /** Task queues already in use, offered as suggestions. */
  queues: string[];
  gmail: { connected: boolean; address: string | null; signature: string | null };
  /** The contact this record is about (the contact itself, or the deal's contact). */
  contact: { id: string; name: string; email: string | null; phone: string | null } | null;
  /** Deals that can be associated (the contact's deals, or the current deal). */
  deals: { id: string; name: string }[];
  /** Set on a deal page. */
  dealId?: string | null;
  /** Saved email templates, offered in the email composer. */
  emailTemplates: { id: string; name: string; subject: string | null; body: string; cc?: string[] }[];
  /** Saved text templates, offered in the text composer. */
  smsTemplates: { id: string; name: string; body: string }[];
  /** Whether Quo texting is set up (QUO_API_KEY present). */
  quoReady: boolean;
  /** Values for template merge fields ({first_name} etc.) on this record. */
  merge: MergeValues;
};

import { brand } from "@brand";

/** Phrases built from brand.config.ts that several pages and emails share. */

/** " or call us at 555-555-5555" when a public phone number is set, otherwise "". */
export const orCallUs = brand.phone ? ` or call us at ${brand.phone}` : "";
/** "Questions? Reply to this email or call …" (or without the phone part). */
export const questionsLine = brand.phone ? `Questions? Reply to this email or call ${brand.phone}.` : "Questions? Just reply to this email.";

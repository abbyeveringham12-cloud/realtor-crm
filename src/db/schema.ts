import {
  primaryKey,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  customType,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { TemplateRecipients } from "../lib/groups";
import type { BookingSettings } from "../lib/booking-settings";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  hubspotOwnerId: text("hubspot_owner_id").unique(),
  /** Gmail account connected for sending (may differ from the sign-in email). */
  gmailAddress: text("gmail_address"),
  /** Google OAuth refresh token with gmail.send, encrypted with AUTH_SECRET (see lib/crypto). */
  gmailRefreshToken: text("gmail_refresh_token"),
  /** First time they opened the CRM (null = invited in Settings > Team but hasn't signed in yet). */
  joinedAt: timestamp("joined_at", { withTimezone: true }),
  /** Emails in Gmail up to this time have been checked for contacts and logged (see lib/gmail-sync). */
  gmailSyncedAt: timestamp("gmail_synced_at", { withTimezone: true }),
  /** HTML signature appended to emails sent from the CRM. */
  emailSignature: text("email_signature"),
  /** Space-separated Google OAuth scopes granted at the last Connect, so Settings can ask for a Reconnect. */
  googleScopes: text("google_scopes"),
  /** Public booking page settings (see lib/booking). Null until set up in Settings. */
  booking: jsonb("booking").$type<BookingSettings>(),
  /** Extra booking links beyond the first, each with its own link name, hours and length. All use the same Google Calendar. */
  bookingLinks: jsonb("booking_links").$type<BookingSettings[]>(),
  /** Settings > Profile. */
  phone: text("phone"),
  timeZone: text("time_zone"),
  /** Profile photo as a small square JPEG data: URL (see lib/square-photo), served at /api/profile/photo/<id>. */
  photoData: text("photo_data"),
  /** Google account picture, saved at Google sign-in; shown when no photo was uploaded. */
  googlePhotoUrl: text("google_photo_url"),
  /** scrypt hash for email-and-password sign-in (lib/password). Null = Google sign-in only. */
  passwordHash: text("password_hash"),
  /** SHA-256 of the emailed reset link's token, and when it stops working. */
  passwordResetHash: text("password_reset_hash"),
  passwordResetExpires: timestamp("password_reset_expires", { withTimezone: true }),
  /** Settings > Texting: the Quo number (phone number id, PN...) this person texts from. Null = the main line. */
  quoPhoneNumberId: text("quo_phone_number_id"),
  /** SHA-256 of the key the Gmail tracker Chrome extension sends (Settings > Gmail). Null = no extension key. */
  extensionKeyHash: text("extension_key_hash").unique(),
  ...timestamps,
});

export const stageKind = pgEnum("stage_kind", ["open", "won", "lost"]);

/** Pipeline stages, in board order. Single pipeline for now. */
export const stages = pgTable("stages", {
  id: uuid("id").primaryKey().defaultRandom(),
  label: text("label").notNull(),
  position: integer("position").notNull(),
  probability: real("probability").notNull().default(0),
  kind: stageKind("kind").notNull().default("open"),
  /** Hidden stages are still valid but collapsed off the board by default. */
  hidden: boolean("hidden").notNull().default(false),
  hubspotStageId: text("hubspot_stage_id").unique(),
  /** Which board tab the stage belongs to: buyers, sellers or ndas (see lib/pipelines). */
  pipeline: text("pipeline").notNull().default("buyers"),
});

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    email: text("email"),
    phone: text("phone"),
    /** E.164 form of `phone`, used to match calls and texts. Kept in sync by the app. */
    phoneNormalized: text("phone_normalized"),
    lifecycleStage: text("lifecycle_stage"),
    leadStatus: text("lead_status"),
    /** How the lead found us (Lead source): Website, Referral... */
    leadSource: text("lead_source"),
    /** Record source: Manual, Intake, HubSpot import detail, etc. */
    source: text("source"),
    /** Street address (from the booking page or entered by hand). */
    address: text("address"),
    city: text("city"),
    /** Latest inquiry text from a form, booking or email ("Message" in HubSpot). Set by /api/intake. */
    message: text("message"),
    // Custom fields carried over from HubSpot
    propertyType: text("property_type"),
    rentalInterest: text("rental_interest"),
    currentlyRenting: text("currently_renting"),
    bedrooms: text("bedrooms"),
    /** Groups this contact belongs to (see lib/groups and brand.config.ts). */
    groups: text("groups").array().notNull().default(sql`'{}'::text[]`),
    // Profile details (left column on the person page)
    price: text("price"),
    timeframe: text("timeframe"),
    financing: text("financing"),
    background: text("background"),
    occupation: text("occupation"),
    /** yyyy-mm-dd */
    birthday: text("birthday"),
    kidsNames: text("kids_names"),
    pets: text("pets"),
    referredBy: text("referred_by"),
    referredDeals: text("referred_deals"),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    hubspotId: text("hubspot_id").unique(),
    /** The matching contact in Quo, so a name shows up when texting from Quo (see lib/quo-contacts). */
    quoContactId: text("quo_contact_id"),
    /** When this contact was last pushed to Quo, and what was pushed (name, email, phone). */
    quoSyncedAt: timestamp("quo_synced_at", { withTimezone: true }),
    quoSyncKey: text("quo_sync_key"),
    ...timestamps,
  },
  (t) => [
    index("contacts_email_idx").on(t.email),
    index("contacts_phone_norm_idx").on(t.phoneNormalized),
    index("contacts_groups_idx").using("gin", t.groups),
  ],
);

export const propertyType = pgEnum("property_type", ["sfh", "duplex", "condo", "townhome", "acreage", "basement_suite"]);
export const furnishing = pgEnum("furnishing", ["furnished", "unfurnished", "partly"]);
/** Which growth goal a deal counts toward once it's won (see lib/goals). */
export const dealType = pgEnum("deal_type", ["inbound", "outbound"]);

export const deals = pgTable(
  "deals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => stages.id),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    /** Legacy single amount from HubSpot. The UI uses the projected revenue range below. */
    amount: numeric("amount", { precision: 14, scale: 2 }),
    revenueMin: numeric("revenue_min", { precision: 14, scale: 2 }),
    revenueMax: numeric("revenue_max", { precision: 14, scale: 2 }),
    propertyType: propertyType("property_type"),
    /** 10 means "10+". */
    bedrooms: smallint("bedrooms"),
    bathrooms: smallint("bathrooms"),
    parking: boolean("parking"),
    address: text("address"),
    furnishing: furnishing("furnishing"),
    /** How many guests the home sleeps; 16 means "16+". */
    guestCount: smallint("guest_count"),
    dealType: dealType("deal_type"),
    closeDate: timestamp("close_date", { withTimezone: true }),
    /** Sale or purchase price. Commission lives in revenueMin/revenueMax (same figure in both). */
    price: numeric("price", { precision: 14, scale: 2 }),
    earnestMoneyDue: timestamp("earnest_money_due", { withTimezone: true }),
    mutualAcceptance: timestamp("mutual_acceptance", { withTimezone: true }),
    dueDiligence: timestamp("due_diligence", { withTimezone: true }),
    finalWalkthrough: timestamp("final_walkthrough", { withTimezone: true }),
    possession: timestamp("possession", { withTimezone: true }),
    agentSplit: text("agent_split"),
    teamSplit: text("team_split"),
    nextStep: text("next_step"),
    description: text("description"),
    stageEnteredAt: timestamp("stage_entered_at", { withTimezone: true }).notNull().defaultNow(),
    /** Position within its board column (lower = higher up). */
    sortOrder: real("sort_order").notNull().default(0),
    hubspotId: text("hubspot_id").unique(),
    ...timestamps,
  },
  (t) => [
    index("deals_stage_idx").on(t.stageId),
    index("deals_contact_idx").on(t.contactId),
    index("deals_property_idx").on(t.propertyType, t.bedrooms),
  ],
);

/** Extra contacts on a deal (the main one stays in deals.contact_id). */
export const dealContacts = pgTable(
  "deal_contacts",
  {
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.dealId, t.contactId] }), index("deal_contacts_contact_idx").on(t.contactId)],
);

export const stageHistory = pgTable(
  "stage_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => stages.id),
    enteredAt: timestamp("entered_at", { withTimezone: true }).notNull(),
    exitedAt: timestamp("exited_at", { withTimezone: true }),
  },
  (t) => [index("stage_history_deal_idx").on(t.dealId)],
);

export const activityType = pgEnum("activity_type", ["note", "task", "call", "email", "meeting", "sms"]);

/**
 * One table for everything on the timeline. Tasks use dueAt/completedAt;
 * calls/emails/meetings use occurredAt, direction and metadata (e.g. transcript, recording URL).
 */
export const activities = pgTable(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: activityType("type").notNull(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    subject: text("subject"),
    /** Plain text, used for search and previews. */
    body: text("body"),
    /** Sanitized rich-text version of body (task notes, emails), when there is one. */
    bodyHtml: text("body_html"),
    direction: text("direction"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    // Task-only fields (HubSpot-style task panel)
    /** To-do, Call, Email */
    taskType: text("task_type"),
    /** low, medium, high */
    priority: text("priority"),
    queue: text("queue"),
    reminderAt: timestamp("reminder_at", { withTimezone: true }),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    /** Repeat rule "<n>:<unit>" (unit day|week|month|year). A new task is created when one is completed. */
    repeat: text("repeat"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    /** Source system id, e.g. "hubspot:call:123" or "quo:sms:AC123". */
    externalId: text("external_id"),
    /**
     * The outside party's phone number (E.164) for calls and texts. Lets a text from an unknown
     * number attach itself to the contact once one is created with that number.
     */
    participantPhone: text("participant_phone"),
    ...timestamps,
  },
  (t) => [
    index("activities_contact_idx").on(t.contactId, t.occurredAt),
    index("activities_deal_idx").on(t.dealId, t.occurredAt),
    index("activities_due_idx").on(t.type, t.completedAt, t.dueAt),
    uniqueIndex("activities_external_idx").on(t.externalId),
    index("activities_participant_idx").on(t.participantPhone),
    index("activities_reminder_idx").on(t.reminderAt),
  ],
);

export const templateKind = pgEnum("template_kind", ["email", "sms"]);

/** Pre-written emails and texts. Merge fields like {first_name} are filled in when one is used. */
export const templates = pgTable(
  "templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: templateKind("kind").notNull(),
    name: text("name").notNull(),
    /** Email subject (emails only). */
    subject: text("subject"),
    /** Email: sanitized HTML. Text: plain text. */
    body: text("body").notNull().default(""),
    /** Saved recipients (contacts and groups) for sending this template from the Templates page. */
    recipients: jsonb("recipients").$type<TemplateRecipients>(),
    /** Email addresses copied on every email sent from this template (e.g. a colleague). */
    cc: text("cc").array().notNull().default(sql`'{}'::text[]`),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("templates_kind_idx").on(t.kind, t.name)],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/** Agreement templates (e.g. a service agreement). Body is sanitized HTML with merge fields like {client_names}. */
export const agreementTemplates = pgTable("agreement_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  body: text("body").notNull().default(""),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
});

/**
 * An agreement sent for e-signature (see lib/agreements). The text is frozen when it is sent, and its
 * SHA-256 (contentHash) is shown on the signing certificate. status: draft (saved, not sent), review (waiting for the sender to
 * sign for the company; the other signers haven't been emailed yet), sent, completed, declined, cancelled, voided, expired.
 * voidedAt/voidReason hold when and why it was cancelled or voided.
 */
export const agreements = pgTable(
  "agreements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Reference shown on the document, e.g. AGR-261127-K3QZ. */
    reference: text("reference").notNull().unique(),
    templateId: uuid("template_id").references(() => agreementTemplates.id, { onDelete: "set null" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    bodyHtml: text("body_html").notNull(),
    /** The field values used to fill the template (client names, services, fee...). */
    fields: jsonb("fields").$type<Record<string, string>>(),
    contentHash: text("content_hash").notNull(),
    status: text("status").notNull().default("sent"),
    senderId: uuid("sender_id").references(() => users.id, { onDelete: "set null" }),
    /** The company's signature: the sender signs first, then the owners are emailed. */
    managerName: text("manager_name"),
    managerEmail: text("manager_email"),
    managerSignedAt: timestamp("manager_signed_at", { withTimezone: true }),
    managerIp: text("manager_ip"),
    /** PNG data URL of the sender's drawn or typed signature, and which ("drawn" | "typed"). */
    managerSignatureData: text("manager_signature_data"),
    managerSignatureKind: text("manager_signature_kind"),
    emailSubject: text("email_subject"),
    emailMessage: text("email_message"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidReason: text("void_reason"),
    /** Signing order: when true, each signer gets their link only after the one before has signed. */
    signingOrder: boolean("signing_order").notNull().default(false),
    /** Automatic reminder every N days to owners who haven't signed (null = off). */
    reminderDays: smallint("reminder_days"),
    /** Links stop working N days after the owners are emailed (null = never); expiresAt is set then. */
    expireDays: smallint("expire_days"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** "Receives a copy" recipients: copied on the signed PDF (and cancel/void/expiry notices), don't sign. */
    ccRecipients: jsonb("cc_recipients").$type<{ name: string; email: string }[]>(),
    signedPdf: bytea("signed_pdf"),
    signedPdfHash: text("signed_pdf_hash"),
    ...timestamps,
  },
  (t) => [index("agreements_deal_idx").on(t.dealId), index("agreements_contact_idx").on(t.contactId), index("agreements_status_idx").on(t.status)],
);

/** One row per person signing. The signing link holds a random token; only its SHA-256 is stored. */
export const agreementSigners = pgTable(
  "agreement_signers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agreementId: uuid("agreement_id")
      .notNull()
      .references(() => agreements.id, { onDelete: "cascade" }),
    position: smallint("position").notNull().default(0),
    /** With a signing order: who signs when (1 first). Signers with the same number get their links together. */
    routingOrder: smallint("routing_order").notNull().default(1),
    name: text("name").notNull(),
    email: text("email").notNull(),
    /** When the party on the agreement isn't the person signing (e.g. a numbered company): the name on the agreement. */
    partyName: text("party_name"),
    tokenHash: text("token_hash").notNull().unique(),
    /** When this signer's current link was last emailed (first send, resend or reminder). */
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    viewedAt: timestamp("viewed_at", { withTimezone: true }),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    declinedAt: timestamp("declined_at", { withTimezone: true }),
    declineReason: text("decline_reason"),
    /** drawn or typed. Both are stored as a PNG data URL. */
    signatureKind: text("signature_kind"),
    signatureData: text("signature_data"),
    signedName: text("signed_name"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    ...timestamps,
  },
  (t) => [index("agreement_signers_agreement_idx").on(t.agreementId)],
);

/** Audit trail: created, sent, viewed, signed, completed, declined, voided, resent. */
export const agreementEvents = pgTable(
  "agreement_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agreementId: uuid("agreement_id")
      .notNull()
      .references(() => agreements.id, { onDelete: "cascade" }),
    signerId: uuid("signer_id").references(() => agreementSigners.id, { onDelete: "set null" }),
    event: text("event").notNull(),
    actorName: text("actor_name"),
    actorEmail: text("actor_email"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    detail: text("detail"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("agreement_events_agreement_idx").on(t.agreementId, t.at)],
);

export type Contact = typeof contacts.$inferSelect;
export type Deal = typeof deals.$inferSelect;
export type Stage = typeof stages.$inferSelect;
export type Activity = typeof activities.$inferSelect;
export type User = typeof users.$inferSelect;
export type Template = typeof templates.$inferSelect;
export type AgreementTemplate = typeof agreementTemplates.$inferSelect;
export type Agreement = typeof agreements.$inferSelect;
export type AgreementSigner = typeof agreementSigners.$inferSelect;
export type AgreementEvent = typeof agreementEvents.$inferSelect;

/**
 * Emails written in the CRM and set to go out later ("Schedule send"). A Netlify scheduled function
 * checks every minute and sends the due ones from the owner's Gmail. kind = compose (the email composer,
 * payload = the composed email) or template (a template sent to one contact, payload = its send input).
 */
export const scheduledEmails = pgTable(
  "scheduled_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("compose"),
    sendAt: timestamp("send_at", { withTimezone: true }).notNull(),
    /** scheduled, sending, sent, failed, canceled */
    status: text("status").notNull().default("scheduled"),
    subject: text("subject"),
    toList: text("to_list"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("scheduled_emails_due_idx").on(t.status, t.sendAt), index("scheduled_emails_contact_idx").on(t.contactId), index("scheduled_emails_deal_idx").on(t.dealId)],
);

/**
 * Confidential mode: the recipient gets a link instead of the message. The page can't be copied,
 * printed or forwarded from, stops working at expiresAt (or when access is removed), and can ask for a
 * passcode texted to the recipient's phone. Only the SHA-256 of the link token is stored.
 */
export const confidentialEmails = pgTable("confidential_emails", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  activityId: uuid("activity_id"),
  senderName: text("sender_name").notNull(),
  subject: text("subject").notNull(),
  html: text("html").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  /** E.164 number the passcode is texted to; null = no passcode. */
  passcodePhone: text("passcode_phone"),
  passcodeHash: text("passcode_hash"),
  passcodeSentAt: timestamp("passcode_sent_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  firstViewedAt: timestamp("first_viewed_at", { withTimezone: true }),
  views: integer("views").notNull().default(0),
  ...timestamps,
});

export type ScheduledEmail = typeof scheduledEmails.$inferSelect;
export type ConfidentialEmail = typeof confidentialEmails.$inferSelect;

/**
 * Editable picklists for contacts: kind "group" (contacts.groups holds `value`, a stable slug, so a
 * rename only changes `label`) and kind "lead_source" (contacts.lead_source holds the label text, so a
 * rename also updates the contacts using it). Managed from the pencil buttons on a contact page.
 */
export const contactOptions = pgTable(
  "contact_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(),
    value: text("value").notNull(),
    label: text("label").notNull(),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("contact_options_kind_value_idx").on(t.kind, t.value)],
);

export type ContactOption = typeof contactOptions.$inferSelect;

/**
 * AI assistant connections (Claude, ChatGPT, Gemini...) over MCP. The CRM is its own OAuth server:
 * an app registers itself (oauth_clients), a signed-in team member approves it on /oauth/authorize
 * (oauth_codes, single use, 5 minutes), and the app gets tokens that act as that member (oauth_tokens).
 * Only SHA-256 hashes of codes and tokens are stored. Disconnecting in Settings revokes the tokens.
 */
export const oauthClients = pgTable("oauth_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: text("redirect_uris").array().notNull(),
  ...timestamps,
});

export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id")
    .notNull()
    .references(() => oauthClients.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessHash: text("access_hash").notNull().unique(),
    refreshHash: text("refresh_hash").notNull().unique(),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }).notNull(),
    refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("oauth_tokens_user_idx").on(t.userId)],
);

export type OauthClient = typeof oauthClients.$inferSelect;

/**
 * Sequences (HubSpot-style): a series of emails, texts and tasks sent to one contact over time, which
 * stops by itself when they reply, book a meeting, or their deal moves on. A sequence can enroll
 * contacts on its own when a deal enters one of its trigger stages (see lib/sequences).
 */
export const sequences = pgTable("sequences", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  /** Off = nothing new is enrolled and no steps run; people already in it wait. */
  active: boolean("active").notNull().default(true),
  /** Stage ids: a deal entering one of these enrolls its contact automatically. */
  triggerStageIds: text("trigger_stage_ids").array().notNull().default(sql`'{}'::text[]`),
  /** Timing, auto-stop and limits (see SequenceSettings in lib/sequence-schedule). */
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  /** Who sends the emails/texts for automatic enrollments (else the deal owner). */
  senderId: uuid("sender_id").references(() => users.id, { onDelete: "set null" }),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  /** Automatic enrollment only counts stage entries from this time on, so turning it on doesn't email old deals. */
  triggersSince: timestamp("triggers_since", { withTimezone: true }).notNull().defaultNow(),
  ...timestamps,
});

/**
 * One step. kind: email, sms or task. delayDays/delayHours wait after the previous step (or after
 * enrolling, for the first). approval: the step waits for someone to press Approve before it goes out.
 */
export const sequenceSteps = pgTable(
  "sequence_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sequenceId: uuid("sequence_id")
      .notNull()
      .references(() => sequences.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    kind: text("kind").notNull(),
    delayDays: integer("delay_days").notNull().default(0),
    delayHours: integer("delay_hours").notNull().default(0),
    /** Email: send as a reply in the same Gmail thread as the sequence's previous email. */
    sameThread: boolean("same_thread").notNull().default(true),
    subject: text("subject"),
    /** Email: HTML. Text: plain text. Task: notes. */
    body: text("body").notNull().default(""),
    templateId: uuid("template_id").references(() => templates.id, { onDelete: "set null" }),
    taskType: text("task_type"),
    taskPriority: text("task_priority"),
    approval: boolean("approval").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("sequence_steps_seq_idx").on(t.sequenceId, t.position)],
);

/**
 * A contact going through a sequence. status: active, paused, approval (a step is waiting for
 * approval), finished, stopped. stepIndex = position of the next step to run; nextRunAt = when.
 */
export const sequenceEnrollments = pgTable(
  "sequence_enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sequenceId: uuid("sequence_id")
      .notNull()
      .references(() => sequences.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
    /** The deal's stage when enrolled, to stop when it moves on. */
    stageId: uuid("stage_id"),
    senderId: uuid("sender_id").references(() => users.id, { onDelete: "set null" }),
    enrolledById: uuid("enrolled_by_id").references(() => users.id, { onDelete: "set null" }),
    /** manual or stage */
    source: text("source").notNull().default("manual"),
    status: text("status").notNull().default("active"),
    stepIndex: integer("step_index").notNull().default(0),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }),
    lastStepAt: timestamp("last_step_at", { withTimezone: true }),
    /** Gmail thread of the sequence's first email, so follow-ups land in the same conversation. */
    threadId: text("thread_id"),
    lastMessageId: text("last_message_id"),
    threadSubject: text("thread_subject"),
    enrolledAt: timestamp("enrolled_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** replied, booked, stage, won, lost, manual, finished, error... */
    endReason: text("end_reason"),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    lastError: text("last_error"),
    ...timestamps,
  },
  (t) => [
    index("sequence_enrollments_due_idx").on(t.status, t.nextRunAt),
    index("sequence_enrollments_contact_idx").on(t.contactId),
    index("sequence_enrollments_seq_idx").on(t.sequenceId, t.status),
    uniqueIndex("sequence_enrollments_live_idx").on(t.sequenceId, t.contactId).where(sql`status in ('active', 'paused', 'approval')`),
  ],
);

/** What happened at each step (sent, task, skipped, failed, approved...), for the step stats and history. */
export const sequenceEvents = pgTable(
  "sequence_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    enrollmentId: uuid("enrollment_id")
      .notNull()
      .references(() => sequenceEnrollments.id, { onDelete: "cascade" }),
    sequenceId: uuid("sequence_id")
      .notNull()
      .references(() => sequences.id, { onDelete: "cascade" }),
    stepId: uuid("step_id"),
    event: text("event").notNull(),
    activityId: uuid("activity_id"),
    detail: text("detail"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sequence_events_seq_idx").on(t.sequenceId, t.stepId), index("sequence_events_enrollment_idx").on(t.enrollmentId)],
);

export type Sequence = typeof sequences.$inferSelect;
export type SequenceStep = typeof sequenceSteps.$inferSelect;
export type SequenceEnrollment = typeof sequenceEnrollments.$inferSelect;

/** Backups of the whole database to an admin's Google Drive (weekly, or "Back up now" in Admin > Backups). */
export const backups = pgTable("backups", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** "scheduled" (weekly) or "manual" (Back up now). */
  trigger: text("trigger").notNull(),
  /** "running", "done" or "error". */
  status: text("status").notNull(),
  fileName: text("file_name"),
  driveFileId: text("drive_file_id"),
  driveLink: text("drive_link"),
  bytes: integer("bytes"),
  rowCount: integer("row_count"),
  error: text("error"),
  /** Whose Google Drive it went to. */
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

/**
 * Templates > Automations: when a deal moves into a stage (or any stage), for all deals or one deal,
 * add a task, send an email or send a text. Runs once per deal per stage (see automation_runs).
 */
export const automations = pgTable("automations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name"),
  active: boolean("active").notNull().default(true),
  /** null = any stage. */
  stageId: uuid("stage_id").references(() => stages.id, { onDelete: "cascade" }),
  /** null = all deals. */
  dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
  /** task | email | sms */
  action: text("action").notNull().default("task"),
  /** Email or text template to send; null = the custom subject/body below. */
  templateId: uuid("template_id").references(() => templates.id, { onDelete: "set null" }),
  /** Task title or email subject. */
  subject: text("subject"),
  /** Task notes, email body (HTML) or text message. */
  body: text("body"),
  taskType: text("task_type").notNull().default("todo"),
  priority: text("priority").notNull().default("medium"),
  dueDays: integer("due_days").notNull().default(0),
  /** HH:MM local time the task is due. */
  dueTime: text("due_time").notNull().default("09:00"),
  /** "busy" = put the task on the owner's Google Calendar at its due time; null = don't. */
  calendar: text("calendar"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  /** Only stage moves after this time run it (set on every save, so editing never re-runs old moves). */
  armedAt: timestamp("armed_at", { withTimezone: true }).notNull().defaultNow(),
  ...timestamps,
});

/** Each time an automation ran on a deal: once per automation, deal and stage. */
export const automationRuns = pgTable(
  "automation_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    automationId: uuid("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    stageId: uuid("stage_id").notNull(),
    /** running | done | failed | skipped */
    status: text("status").notNull().default("running"),
    detail: text("detail"),
    activityId: uuid("activity_id"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("automation_runs_once_idx").on(t.automationId, t.dealId, t.stageId), index("automation_runs_at_idx").on(t.at)],
);

export type Automation = typeof automations.$inferSelect;

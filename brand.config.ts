/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  BRAND + INDUSTRY SETTINGS: the one file to edit when setting up a new company.
 * ─────────────────────────────────────────────────────────────────────────────
 * Change the values below, save, and redeploy. You don't need to touch any other file.
 * Your logo goes in the /public folder (replace public/logo.svg, or add your own file and
 * point `logo` at it). The browser-tab icon is src/app/icon.svg.
 */

export const brand = {
  /** Short company name, used in sentences: "Sign for Acme", "Booked through the Acme booking page". */
  name: "Abbys CRM",
  /** Legal name, printed on agreement signature blocks and email footers. */
  legalName: "Abbys CRM",
  /** What the app is called: browser tab, invite emails, AI assistant connections. */
  appName: "Abbys CRM",
  /** Letters shown beside the logo in the top bar and on the sign-in page. Leave "" for logo only. */
  headerText: "ABBYS CRM",
  /** Logo file in /public, shown in the top bar, sign-in page and public pages. */
  logo: "/logo.svg",
  /** Public phone number for customers ("Questions? Call 555-555-5555"). Leave "" to hide it. */
  phone: "",
  /** Your website (used for links in the website popup and emails). */
  website: "https://example.com",
  /** Example address shown as a placeholder when inviting teammates. */
  exampleEmail: "name@example.com",

  /** Colours (hex). primary = buttons and links, dark = headings and top bar, light = soft highlights. */
  colors: {
    primary: "#1590a8",
    dark: "#163a40",
    light: "#bfe8f0",
    lightest: "#e6f4f7",
    accent: "#4fc3d9",
    /** Top navigation bar background. */
    nav: "#163a40",
  },

  /** Any Google Font name (fonts.google.com). */
  font: "Inter",

  /** Currency for money amounts (ISO code, e.g. USD, CAD, EUR, GBP). */
  currency: "CAD",

  /** Time zone for every date and time shown in the CRM (IANA name, e.g. America/New_York). */
  timeZone: "America/Edmonton",
  /** How to describe that time zone to people, e.g. "Eastern time". */
  timeZoneLabel: "Mountain time",
  /** Holidays sequences skip when "Skip statutory holidays" is ticked: "none" or "alberta" (Canada). */
  holidays: "alberta" as "none" | "alberta",
  /** Dashboard weather banner: Environment Canada city page id (Calgary = ab-52; list at api.weather.gc.ca, collection citypageweather-realtime). Blank hides the weather. */
  weatherCity: "ab-52",
};

/**
 * Industry words. Rename these to match how your business talks, e.g. a law firm might call
 * customers "clients" and an agency might call agreements "contracts".
 */
export const terms = {
  /** The people you sign agreements with (plural), e.g. "clients", "owners", "customers". */
  customers: "clients",
  /** The role label for the people signing (singular), e.g. "Client", "Owner", "Customer". */
  signerRole: "Client",
  /** The role your company signs as on agreements, e.g. "Company", "Manager", "Provider". */
  companyRole: "Brokerage",
  /** Default name of an agreement template. */
  agreementName: "Buyer Representation Agreement",
  /** Message shown on a new agreement email. */
  agreementIntro: "Thanks again for choosing us. Your agreement is ready. Please review it and sign online using the button below. It only takes a minute.",
};

/**
 * Pipeline stages created by `npm run db:seed`, one list per board tab (pipeline: buyers, sellers, ndas). You can rename, reorder and add stages later in the
 * app. kind: "open" (in progress), "won" or "lost". probability: 0 to 1, used for weighted value.
 * Hidden stages are tucked away on the board until "Show closed stages" is ticked.
 */
export const pipeline = [
  // Buyers tab
  { key: "new", label: "New lead", probability: 0.05, kind: "open", hidden: false, pipeline: "buyers" },
  { key: "preapproval", label: "Pre-approval", probability: 0.15, kind: "open", hidden: false, pipeline: "buyers" },
  { key: "consult", label: "Consult booked", probability: 0.25, kind: "open", hidden: false, pipeline: "buyers" },
  { key: "showings", label: "Showings", probability: 0.4, kind: "open", hidden: false, pipeline: "buyers" },
  { key: "offer", label: "Offer made", probability: 0.6, kind: "open", hidden: false, pipeline: "buyers" },
  { key: "conditional", label: "Conditional", probability: 0.75, kind: "open", hidden: false, pipeline: "buyers" },
  { key: "firm", label: "Firm / Pending", probability: 0.95, kind: "open", hidden: false, pipeline: "buyers" },
  { key: "closed", label: "Closed", probability: 1.0, kind: "won", hidden: false, pipeline: "buyers" },
  { key: "inactive", label: "Inactive", probability: 0, kind: "lost", hidden: true, pipeline: "buyers" },
  { key: "lost", label: "Lost", probability: 0, kind: "lost", hidden: true, pipeline: "buyers" },
  // Sellers tab
  { key: "s-appt", label: "Listing appointment", probability: 0.2, kind: "open", hidden: false, pipeline: "sellers" },
  { key: "s-signed", label: "Signed listing", probability: 0.4, kind: "open", hidden: false, pipeline: "sellers" },
  { key: "s-listed", label: "Listed", probability: 0.5, kind: "open", hidden: false, pipeline: "sellers" },
  { key: "s-conditional", label: "Conditional", probability: 0.75, kind: "open", hidden: false, pipeline: "sellers" },
  { key: "s-pending", label: "Pending", probability: 0.95, kind: "open", hidden: false, pipeline: "sellers" },
  { key: "s-closed", label: "Closed", probability: 1.0, kind: "won", hidden: false, pipeline: "sellers" },
  { key: "s-expired", label: "Expired", probability: 0, kind: "lost", hidden: true, pipeline: "sellers" },
  // NDAs tab
  { key: "n-sent", label: "NDA sent", probability: 0.3, kind: "open", hidden: false, pipeline: "ndas" },
  { key: "n-signed", label: "NDA signed", probability: 0.6, kind: "open", hidden: false, pipeline: "ndas" },
  { key: "n-closed", label: "Closed", probability: 1.0, kind: "won", hidden: false, pipeline: "ndas" },
  { key: "n-inactive", label: "Inactive", probability: 0, kind: "lost", hidden: true, pipeline: "ndas" },
] as const;

/**
 * Stages the CRM moves a deal to on its own (matched by label; it only ever moves deals forward).
 * Use "" to turn one off.
 */
export const automationStages = {
  /** When someone books a meeting on your booking page. */
  meetingBooked: "Consult booked",
  /** When an agreement is sent for signature. */
  agreementSent: "Consult booked",
  /** When everyone has signed an agreement. */
  agreementSigned: "Showings",
};

/**
 * Dashboard value tiers: what share of each deal's lifetime value counts at each stage
 * (matched by stage label). Stages not listed count 0.
 */
export const valueTiers = [
  { weight: 0.1, stages: ["New lead", "Pre-approval", "Consult booked", "Showings", "Listing appointment", "Signed listing", "Listed"] },
  { weight: 0.6, stages: ["Offer made", "Conditional", "NDA sent", "NDA signed"] },
  { weight: 1, stages: ["Firm / Pending", "Pending", "Closed"] },
];

/**
 * Lifetime value of a deal = projected yearly revenue x share x years.
 * e.g. a 5% commission for 5 years: { share: 0.05, years: 5 }. For plain sales use { share: 1, years: 1 }.
 */
export const lifetimeValue = { share: 1, years: 1 };

/** Starting contact groups (editable later from any contact page). value = short lower-case id. */
export const contactGroups = [
  { value: "buyers", label: "Buyers" },
  { value: "sellers", label: "Sellers" },
  { value: "sphere", label: "Sphere" },
  { value: "past", label: "Past clients" },
  { value: "investors", label: "Investors" },
];

/**
 * Contact groups whose emails never use first names (e.g. a group you send newsletters to).
 * Sequences use the fallback (like "there") for them. Use group values from above.
 */
export const noFirstNameGroups: string[] = [];

/** Starting "Lead source" choices (editable later from any contact page). */
export const leadSources = ["Website", "Realtor.ca", "Referral", "Sphere", "Open house", "Sign call", "Instagram", "Facebook", "Past client", "Other"];

/** Deal types: which growth goal a won deal counts toward. Keep the two values (inbound, outbound); rename the labels. */
export const dealTypes = [
  { value: "inbound", label: "Buyer", hint: "Buyer clients" },
  { value: "outbound", label: "Seller", hint: "Listings" },
] as const;

/** Dashboard growth goal: how many deals to win between start and end, split by deal type. */
export const growthGoal = {
  start: "2026-01-01",
  end: "2027-12-31",
  total: 24,
  byType: { inbound: 12, outbound: 12 },
  /** Heading on the dashboard tracker. */
  label: "Homes closed",
};

/** Turn optional features on or off. */
export const features = {
  /** Real-estate fields on deals: property type, bedrooms, bathrooms, guests, parking, furnishing. */
  propertyFields: false,
};

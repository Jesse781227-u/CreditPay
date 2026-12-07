import { z } from "zod";
import { emailSchema, fullNameSchema, otpSchema, phoneSchema } from "./schemas.js";

/** The 36 states and the FCT, as people write them. */
export const NIGERIAN_STATES = [
  "Abia",
  "Adamawa",
  "Akwa Ibom",
  "Anambra",
  "Bauchi",
  "Bayelsa",
  "Benue",
  "Borno",
  "Cross River",
  "Delta",
  "Ebonyi",
  "Edo",
  "Ekiti",
  "Enugu",
  "FCT (Abuja)",
  "Gombe",
  "Imo",
  "Jigawa",
  "Kaduna",
  "Kano",
  "Katsina",
  "Kebbi",
  "Kogi",
  "Kwara",
  "Lagos",
  "Nasarawa",
  "Niger",
  "Ogun",
  "Ondo",
  "Osun",
  "Oyo",
  "Plateau",
  "Rivers",
  "Sokoto",
  "Taraba",
  "Yobe",
  "Zamfara",
] as const;

export type NigerianState = (typeof NIGERIAN_STATES)[number];

/** Collapse spacing and use title case so "ikeja ", "IKEJA" and "Ikeja" group together. */
export function tidyPlace(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word) =>
      // Short capitalised words are abbreviations people expect to see as typed: GRA, VI, FHA.
      /^\p{Lu}{2,3}$/u.test(word)
        ? word
        : word.toLowerCase().replace(/(^|[\-/(])(\p{L})/gu, (_match, lead: string, letter: string) => lead + letter.toUpperCase()),
    )
    .join(" ");
}

/** Lowercase, no punctuation or "state", so "Lagos State.", "lagos" and "LAGOS" all match. */
function stateKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/\bstate\b/g, "")
    .replace(/[^a-z]/g, "");
}

const STATE_ALIASES: Record<string, NigerianState> = {
  fct: "FCT (Abuja)",
  abuja: "FCT (Abuja)",
  fctabuja: "FCT (Abuja)",
  federalcapitalterritory: "FCT (Abuja)",
  nassarawa: "Nasarawa",
};

/** The state a person typed, matched to the official list, or null. */
export function matchState(value: string): NigerianState | null {
  const key = stateKey(value);
  if (!key) return null;
  return STATE_ALIASES[key] ?? NIGERIAN_STATES.find((state) => stateKey(state) === key) ?? null;
}

export interface ParsedAddress {
  area: string;
  city: string;
  state: NigerianState;
}

/** Where CreditPay opens first. Only addresses in these states can join the waitlist for now. */
export const LAUNCH_STATES: readonly NigerianState[] = ["Oyo"];
export const LAUNCH_AREA_NAME = "Oyo State";
export const OUTSIDE_LAUNCH_AREA_ERROR = `CreditPay is starting in ${LAUNCH_AREA_NAME} only for now. We'll open in other states later.`;
export const inLaunchArea = (state: string): boolean => (LAUNCH_STATES as readonly string[]).includes(state);

/** Spending limits run from this base up to the maximum, in naira. */
export const BASE_SPENDING_LIMIT_NAIRA = 40_000;
export const MAX_SPENDING_LIMIT_NAIRA = 150_000;

export const ADDRESS_FORMAT_ERROR = "Enter your area, city and state, e.g. Bodija, Ibadan, Oyo State.";
export const ADDRESS_STATE_ERROR = "We couldn't find that state. End with your state, e.g. Oyo State.";

const HOUSE_NUMBER = /^(no\.?\s*)?\d+[a-z]?$/i;

/**
 * Reads the "Area, City, State" field. Only those three parts are kept: the waitlist doesn't need a
 * street (NDPA data minimisation), so anything typed before them is dropped and never stored.
 */
export function parseAddress(value: string): ParsedAddress | { error: string } {
  const parts = value
    .trim()
    .replace(/\.+$/, "")
    .split(",")
    .map((part) => part.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  // "12, Adeola Raji Street, ..." : a house number on its own belongs to the street after it.
  while (parts.length > 1 && HOUSE_NUMBER.test(parts[0] as string)) parts.splice(0, 2, `${parts[0]} ${parts[1]}`);
  if (parts.length < 3) return { error: ADDRESS_FORMAT_ERROR };
  const state = matchState(parts.at(-1) as string);
  if (!state) return { error: ADDRESS_STATE_ERROR };
  return {
    area: tidyPlace(parts.at(-3) as string),
    city: tidyPlace(parts.at(-2) as string),
    state,
  };
}

export const homeAddressSchema = z
  .string()
  .trim()
  .max(240)
  .transform((value, ctx) => {
    const parsed = parseAddress(value);
    if ("error" in parsed) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.error });
      return z.NEVER;
    }
    return { full: `${parsed.area}, ${parsed.city}, ${parsed.state}`, ...parsed };
  });

/** Usual monthly income (salary or other), in naira. Sizes spending limits by area before launch. */
export const SALARY_RANGES = [
  { value: "under_100k", label: "Under ₦100,000" },
  { value: "100k_250k", label: "₦100,000 – ₦249,999" },
  { value: "250k_500k", label: "₦250,000 – ₦499,999" },
  { value: "500k_1m", label: "₦500,000 – ₦999,999" },
  { value: "1m_2m", label: "₦1,000,000 – ₦1,999,999" },
  { value: "over_2m", label: "₦2,000,000 or more" },
] as const;
export type SalaryRange = (typeof SALARY_RANGES)[number]["value"];
const SALARY_VALUES = SALARY_RANGES.map((range) => range.value) as [SalaryRange, ...SalaryRange[]];
export const salaryRangeSchema = z.enum(SALARY_VALUES, { errorMap: () => ({ message: "Choose your monthly salary range" }) });

export const REFERRAL_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{7}$/;

/**
 * Throwaway inbox services. Joining with one is refused, so invites can't be padded with fake friends.
 * Not exhaustive: it covers the services that turn up most in referral abuse.
 */
export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "10minutemail.com", "20minutemail.com", "33mail.com", "anonaddy.me", "burnermail.io", "discard.email",
  "dispostable.com", "emailondeck.com", "fakeinbox.com", "getairmail.com", "getnada.com", "guerrillamail.com",
  "guerrillamail.net", "guerrillamailblock.com", "inboxkitten.com", "maildrop.cc", "mailinator.com", "mailnesia.com",
  "mailpoof.com", "mintemail.com", "moakt.com", "mohmal.com", "mytemp.email", "nada.email", "sharklasers.com",
  "spam4.me", "spamgourmet.com", "temp-mail.io", "temp-mail.org", "tempail.com", "tempmail.dev", "tempmail.net",
  "tempmailo.com", "tempr.email", "throwawaymail.com", "trashmail.com", "trashmail.de", "yopmail.com", "yopmail.fr",
  "1secmail.com", "1secmail.org", "emailfake.com", "dropmail.me", "minuteinbox.com", "tmail.ws", "tmpmail.org",
]);

export function isDisposableEmail(email: string): boolean {
  const domain = email.split("@").pop()?.trim().toLowerCase() ?? "";
  return DISPOSABLE_EMAIL_DOMAINS.has(domain);
}

export const DISPOSABLE_EMAIL_MESSAGE = "Please use your personal email. Temporary email addresses can't join.";

/**
 * The invite reward: a place in line. Everyone starts at the place they joined; each friend who joins with
 * their code and confirms their email moves them this many places forward. Kept here so the server, the
 * emails and the site all say the same number.
 */
export const PLACES_PER_INVITE = 100;

export const preferencesSchema = z.object({ marketingOptIn: z.boolean() });

export const joinWaitlistSchema = z.object({
  fullName: fullNameSchema,
  email: emailSchema.refine((email) => !isDisposableEmail(email), { message: DISPOSABLE_EMAIL_MESSAGE }),
  phone: phoneSchema,
  address: homeAddressSchema.refine((address) => inLaunchArea(address.state), { message: OUTSIDE_LAUNCH_AREA_ERROR }),
  salaryRange: salaryRangeSchema,
  referralCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(REFERRAL_CODE_PATTERN)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  acceptedTerms: z.literal(true, { errorMap: () => ({ message: "Please accept to continue" }) }),
  /** Separate and optional: news and offers beyond the launch messages the waitlist itself sends. */
  marketingOptIn: z.boolean().optional().default(false),
  consentVersion: z.string().trim().min(1).max(20),
});

export type JoinWaitlistInput = z.infer<typeof joinWaitlistSchema>;

export const emailLinkSchema = z.object({ token: z.string().min(20).max(200) });
export const requestEmailLinkSchema = z.object({ email: emailSchema });
export const verifyPhoneSchema = z.object({ code: otpSchema });

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(1000).startsWith("https://"),
  keys: z.object({
    p256dh: z.string().min(20).max(200),
    auth: z.string().min(8).max(100),
  }),
});

/** Every message kind ever sent. verify_reminder (48 hours before launch) is retired: kept so old rows still read. */
export const CAMPAIGN_TEMPLATES = ["verify_reminder", "launch_day", "custom"] as const;
/** What staff can create now. */
export const NEW_CAMPAIGN_TEMPLATES = ["launch_day", "custom"] as const;

/** Launch day, Lagos time. */
export const LAUNCH_DATE = "2027-02-01";
export const LAUNCH_DATE_LABEL = "1 February 2027";
export type CampaignTemplate = (typeof CAMPAIGN_TEMPLATES)[number];

/** Push titles are cut off past about 50 characters on most phones; bodies past about 180. */
export const CUSTOM_TITLE_MAX = 60;
export const CUSTOM_BODY_MAX = 240;

export const createCampaignSchema = z
  .object({
    template: z.enum(NEW_CAMPAIGN_TEMPLATES),
    audience: z.literal("all").default("all"),
    /** The launch date the fixed messages mention. Not used by a custom message. */
    launchAt: z.coerce.date().optional(),
    /** When to start sending. Defaults to now. */
    sendAt: z.coerce.date().optional(),
    /** A custom message's own words. */
    title: z.string().trim().max(CUSTOM_TITLE_MAX).optional(),
    body: z.string().trim().max(CUSTOM_BODY_MAX).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.template === "custom") {
      if (!value.title) ctx.addIssue({ code: "custom", path: ["title"], message: "Write a title" });
      if (!value.body) ctx.addIssue({ code: "custom", path: ["body"], message: "Write the message" });
    } else if (!value.launchAt) {
      ctx.addIssue({ code: "custom", path: ["launchAt"], message: "Choose the launch date" });
    }
  });

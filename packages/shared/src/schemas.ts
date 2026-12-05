import { z } from "zod";
import { nairaToKobo } from "./money.js";

/* ------------------------------------------------------------------ *
 * Primitives
 * ------------------------------------------------------------------ */

/** Normalise Nigerian mobile numbers to E.164 (+234...). */
export function normalisePhone(input: string): string {
  const digits = input.replace(/[^\d+]/g, "").replace(/^\+/, "");
  if (/^0[789][01]\d{8}$/.test(digits)) return `+234${digits.slice(1)}`;
  if (/^234[789][01]\d{8}$/.test(digits)) return `+${digits}`;
  if (/^[789][01]\d{8}$/.test(digits)) return `+234${digits}`;
  throw new Error(`Invalid Nigerian phone number: ${input}`);
}

export const phoneSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    try {
      return normalisePhone(value);
    } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a valid Nigerian mobile number" });
      return z.NEVER;
    }
  });

export const emailSchema = z.string().trim().toLowerCase().email().max(254);

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(128)
  .refine((value) => /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value), {
    message: "Password must include upper case, lower case and a digit",
  });

/** Amounts arrive as integer kobo. Naira strings are accepted only from tooling, not APIs. */
export const koboAmount = z
  .number()
  .int("Amount must be an integer number of kobo")
  .min(1)
  .max(9_000_000_000_000);

export const nairaAmountString = z.string().transform((value, ctx) => {
  try {
    return nairaToKobo(value);
  } catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid amount" });
    return z.NEVER;
  }
});

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().optional(),
});

/* ------------------------------------------------------------------ *
 * Auth
 * ------------------------------------------------------------------ */

export const registerSchema = z.object({
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  acceptedTerms: z.literal(true),
  consentVersion: z.string().trim().min(1).max(20),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

/** First name and surname, with spacing tidied. Used by the waitlist form. */
export const fullNameSchema = z
  .string()
  .trim()
  .max(120)
  .transform((value) => value.replace(/\s+/g, " "))
  .refine((value) => value.split(" ").length >= 2 && value.length >= 4, {
    message: "Enter your first name and surname",
  });

export const otpSchema = z.string().regex(/^\d{6}$/, "Code must be 6 digits");

/* ------------------------------------------------------------------ *
 * Vendors (admin only)
 * ------------------------------------------------------------------ */

export const businessCategorySchema = z.enum([
  "groceries",
  "pharmacy",
  "household",
  "personal_care",
  "other_essentials",
]);

const gpsSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const bankAccountInputSchema = z.object({
  bankCode: z.string().trim().regex(/^\d{3,6}$/, "Bank code must be 3–6 digits"),
  bankName: z.string().trim().min(2).max(120),
  accountNumber: z.string().trim().regex(/^\d{10}$/, "Account number must be 10 digits"),
  accountName: z.string().trim().min(2).max(160),
});

export const createVendorSchema = z.object({
  businessName: z.string().trim().min(2).max(160),
  registeredBusinessName: z.string().trim().max(160).optional(),
  registrationNumber: z.string().trim().max(60).optional(),
  businessCategory: businessCategorySchema,
  description: z.string().trim().min(10).max(1000),
  contactPerson: z.string().trim().min(2).max(120),
  contactPhone: phoneSchema,
  contactEmail: emailSchema,
  address: z.string().trim().min(5).max(400),
  location: gpsSchema,
  openingHours: z.string().trim().max(200).optional(),
  bank: bankAccountInputSchema,
  agreementReference: z.string().trim().min(1).max(80),
  assignedSalesRepresentativeId: z.string().uuid().optional(),
  owner: z
    .object({
      email: emailSchema,
      phone: phoneSchema,
      firstName: z.string().trim().min(1).max(80),
      lastName: z.string().trim().min(1).max(80),
    })
    .optional(),
});

export const updateVendorSchema = z.object({
  businessName: z.string().trim().min(2).max(160).optional(),
  registeredBusinessName: z.string().trim().max(160).optional(),
  description: z.string().trim().min(10).max(1000).optional(),
  contactPerson: z.string().trim().min(2).max(120).optional(),
  contactPhone: phoneSchema.optional(),
  contactEmail: emailSchema.optional(),
  address: z.string().trim().min(5).max(400).optional(),
  location: gpsSchema.optional(),
  openingHours: z.string().trim().max(200).optional(),
});

/** A vendor may request a profile change; sensitive fields are excluded by construction. */
export const vendorProfileRequestSchema = z.object({
  businessName: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().min(10).max(1000).optional(),
  contactPerson: z.string().trim().min(2).max(120).optional(),
  contactPhone: phoneSchema.optional(),
  contactEmail: emailSchema.optional(),
  address: z.string().trim().min(5).max(400).optional(),
  openingHours: z.string().trim().max(200).optional(),
  reason: z.string().trim().min(10).max(500),
});

export const proposeBankAccountSchema = bankAccountInputSchema.extend({
  reason: z.string().trim().min(10).max(500),
});

export const approveBankAccountSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reason: z.string().trim().min(5).max(500),
});

/* ------------------------------------------------------------------ *
 * Purchases
 * ------------------------------------------------------------------ */

export const createPurchaseRequestSchema = z.object({
  /** Preferred: a platform customer reference scanned/typed by the vendor. */
  customerReference: z.string().trim().min(3).max(40).optional(),
  /** Fallback for assisted lookup; the response never confirms whether a phone exists. */
  customerPhone: phoneSchema.optional(),
  amountKobo: koboAmount,
  description: z.string().trim().min(3).max(200),
  receiptReference: z.string().trim().max(80).optional(),
});

export const authorisePurchaseSchema = z.object({
  /** Either the human reference or the QR token from the vendor screen. */
  reference: z.string().trim().min(3).max(120).optional(),
  qrToken: z.string().trim().min(16).max(200).optional(),
  amountKobo: koboAmount,
  idempotencyKey: z.string().trim().min(8).max(200),
});

export const declinePurchaseSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

/* ------------------------------------------------------------------ *
 * Repayments / refunds
 * ------------------------------------------------------------------ */

export const initiateRepaymentSchema = z.object({
  amountKobo: koboAmount,
  idempotencyKey: z.string().trim().min(8).max(200),
});

export const refundRequestSchema = z.object({
  amountKobo: koboAmount,
  reason: z.string().trim().min(10).max(500),
});

/* ------------------------------------------------------------------ *
 * Directory
 * ------------------------------------------------------------------ */

export const nearbyVendorsSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().min(0.5).max(50).default(5),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateVendorInput = z.infer<typeof createVendorSchema>;
export type UpdateVendorInput = z.infer<typeof updateVendorSchema>;
export type CreatePurchaseRequestInput = z.infer<typeof createPurchaseRequestSchema>;
export type AuthorisePurchaseInput = z.infer<typeof authorisePurchaseSchema>;
export type ProposeBankAccountInput = z.infer<typeof proposeBankAccountSchema>;

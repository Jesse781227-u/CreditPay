import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * A sign-up in progress. The user row is only created at the last step, so a phone number
 * or email is never claimed by someone who has not proved the phone is theirs. BVN and NIN
 * values are never stored: only the provider's reference for each check.
 */
export const onboardingApplications = pgTable(
  "onboarding_applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    fullName: text("full_name").notNull(),
    phone: text("phone").notNull(),
    email: text("email").notNull(),
    residentialAddress: text("residential_address").notNull(),
    consentVersion: text("consent_version").notNull(),
    consentAcceptedAt: timestamp("consent_accepted_at", { withTimezone: true }).notNull(),
    ip: text("ip"),
    identityAttempts: integer("identity_attempts").notNull().default(0),
    identityProvider: text("identity_provider"),
    bvnReference: text("bvn_reference"),
    ninReference: text("nin_reference"),
    identityVerifiedAt: timestamp("identity_verified_at", { withTimezone: true }),
    otpHash: text("otp_hash"),
    otpExpiresAt: timestamp("otp_expires_at", { withTimezone: true }),
    otpSentAt: timestamp("otp_sent_at", { withTimezone: true }),
    otpSends: integer("otp_sends").notNull().default(0),
    otpAttempts: integer("otp_attempts").notNull().default(0),
    phoneVerifiedAt: timestamp("phone_verified_at", { withTimezone: true }),
    loginId: text("login_id").unique(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("onboarding_applications_phone_idx").on(table.phone, table.createdAt),
    index("onboarding_applications_expires_idx").on(table.expiresAt),
  ],
);

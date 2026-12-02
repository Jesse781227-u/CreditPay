import { check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import {
  applicationStatusEnum,
  creditAccountStatusEnum,
  verificationStatusEnum,
} from "./enums";
import { users } from "./auth";

export const creditApplications = pgTable(
  "credit_applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    applicationStatus: applicationStatusEnum("application_status").notNull().default("DRAFT"),
    requestedLimitKobo: integer("requested_limit_kobo").notNull(),
    monthlyIncomeKobo: integer("monthly_income_kobo"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewerId: uuid("reviewer_id").references(() => users.id, { onDelete: "set null" }),
    decisionReason: text("decision_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("credit_applications_user_idx").on(table.userId),
    index("credit_applications_status_idx").on(table.applicationStatus),
    check("credit_applications_requested_non_negative", sql`${table.requestedLimitKobo} >= 0`),
  ],
);

export const creditAccounts = pgTable(
  "credit_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "restrict" }),
    status: creditAccountStatusEnum("status").notNull().default("PENDING"),
    currency: text("currency").notNull().default("NGN"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("credit_accounts_currency_ngn", sql`${table.currency} = 'NGN'`)],
);

export const creditLimits = pgTable(
  "credit_limits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creditAccountId: uuid("credit_account_id")
      .notNull()
      .references(() => creditAccounts.id, { onDelete: "restrict" }),
    approvedLimitKobo: integer("approved_limit_kobo").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    effectiveUntil: timestamp("effective_until", { withTimezone: true }),
    decisionReference: text("decision_reference").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("credit_limits_account_idx").on(table.creditAccountId, table.effectiveFrom),
    check("credit_limits_non_negative", sql`${table.approvedLimitKobo} >= 0`),
    check(
      "credit_limits_effective_window",
      sql`${table.effectiveUntil} is null or ${table.effectiveUntil} > ${table.effectiveFrom}`,
    ),
  ],
);

export const identityChecksForCredit = pgTable(
  "credit_identity_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => creditApplications.id, { onDelete: "cascade" }),
    checkType: text("check_type").notNull(),
    status: verificationStatusEnum("status").notNull(),
    reference: text("reference"),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("credit_identity_checks_unique").on(table.applicationId, table.checkType),
  ],
);

import {
  boolean,
  check,
  doublePrecision,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import {
  agreementStatusEnum,
  bankApprovalStatusEnum,
  bankVerificationStatusEnum,
  businessCategoryEnum,
  locationStatusEnum,
  vendorStatusEnum,
  vendorUserRoleEnum,
} from "./enums";
import { users } from "./auth";

export const vendors = pgTable(
  "vendors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique(),
    businessName: text("business_name").notNull(),
    registeredBusinessName: text("registered_business_name"),
    registrationNumber: text("registration_number"),
    businessCategory: businessCategoryEnum("business_category").notNull(),
    businessDescription: text("business_description").notNull(),
    contactPerson: text("contact_person").notNull(),
    contactEmail: text("contact_email").notNull(),
    contactPhone: text("contact_phone").notNull(),
    address: text("address").notNull(),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    openingHours: text("opening_hours"),
    status: vendorStatusEnum("status").notNull().default("PROSPECT"),
    createdByAdminId: uuid("created_by_admin_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    assignedSalesRepresentativeId: uuid("assigned_sales_representative_id").references(
      () => users.id,
      { onDelete: "set null" },
    ),
    agreementReference: text("agreement_reference").notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    suspensionReason: text("suspension_reason"),
    terminatedAt: timestamp("terminated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("vendors_status_idx").on(table.status),
    index("vendors_category_idx").on(table.businessCategory),
    index("vendors_geo_idx").on(table.latitude, table.longitude),
    check(
      "vendors_latitude_range",
      sql`${table.latitude} between -90 and 90`,
    ),
    check(
      "vendors_longitude_range",
      sql`${table.longitude} between -180 and 180`,
    ),
  ],
);

/**
 * Settlement accounts are append-only. A change is a new row plus a history entry and a
 * supersede of the previous row; nothing is ever overwritten in place.
 */
export const vendorBankAccounts = pgTable(
  "vendor_bank_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    bankCode: text("bank_code").notNull(),
    bankName: text("bank_name").notNull(),
    accountNumberEncrypted: text("account_number_encrypted").notNull(),
    accountNumberMasked: text("account_number_masked").notNull(),
    accountNumberLast4: text("account_number_last4").notNull(),
    accountName: text("account_name").notNull(),
    verificationStatus: bankVerificationStatusEnum("verification_status")
      .notNull()
      .default("UNVERIFIED"),
    verificationProvider: text("verification_provider"),
    verificationReference: text("verification_reference"),
    /** Provider-returned account name, retained so mismatches are auditable later. */
    resolvedAccountName: text("resolved_account_name"),
    verifiedBy: uuid("verified_by").references(() => users.id, { onDelete: "set null" }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    approvalStatus: bankApprovalStatusEnum("approval_status").notNull().default("PENDING"),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }),
    effectiveUntil: timestamp("effective_until", { withTimezone: true }),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("vendor_bank_accounts_vendor_idx").on(table.vendorId),
    // Exactly one approved, current settlement account per vendor.
    uniqueIndex("vendor_bank_accounts_one_approved")
      .on(table.vendorId)
      .where(sql`${table.approvalStatus} = 'APPROVED' and ${table.supersededAt} is null`),
    check(
      "vendor_bank_accounts_account_number_last4_len",
      sql`char_length(${table.accountNumberLast4}) = 4`,
    ),
  ],
);

export const vendorBankAccountHistory = pgTable(
  "vendor_bank_account_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    previousAccountId: uuid("previous_account_id").references(() => vendorBankAccounts.id, {
      onDelete: "set null",
    }),
    newAccountId: uuid("new_account_id")
      .notNull()
      .references(() => vendorBankAccounts.id, { onDelete: "restrict" }),
    changeReason: text("change_reason").notNull(),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("vendor_bank_account_history_vendor_idx").on(table.vendorId, table.createdAt),
  ],
);

export const vendorUsers = pgTable(
  "vendor_users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: vendorUserRoleEnum("role").notNull().default("STAFF"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("vendor_users_unique").on(table.vendorId, table.userId)],
);

export const vendorAgreements = pgTable(
  "vendor_agreements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    agreementReference: text("agreement_reference").notNull().unique(),
    agreementStatus: agreementStatusEnum("agreement_status").notNull().default("DRAFT"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }),
    effectiveUntil: timestamp("effective_until", { withTimezone: true }),
    documentReference: text("document_reference"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("vendor_agreements_vendor_idx").on(table.vendorId)],
);

export const vendorLocations = pgTable(
  "vendor_locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "cascade" }),
    label: text("label"),
    address: text("address").notNull(),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    openingHours: text("opening_hours"),
    status: locationStatusEnum("status").notNull().default("ACTIVE"),
    /** Coordinates are verified by an administrator at onboarding, not self-asserted. */
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: uuid("verified_by").references(() => users.id, { onDelete: "set null" }),
    isPrimary: boolean("is_primary").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("vendor_locations_vendor_idx").on(table.vendorId)],
);

import { pgEnum } from "drizzle-orm/pg-core";

/**
 * Enum values are declared here as literals so the schema has no runtime dependency on
 * the application packages (the migration generator loads this file directly).
 * `test/domain-contract.test.ts` asserts these stay identical to the shared domain
 * constants.
 */

export const USER_STATUSES = [
  "PENDING_VERIFICATION",
  "ACTIVE",
  "SUSPENDED",
  "CLOSED",
] as const;

export const VERIFICATION_TYPES = ["BVN", "NIN"] as const;

export const VERIFICATION_STATUSES = ["PENDING", "VERIFIED", "FAILED", "MISMATCH"] as const;

export const EMPLOYMENT_STATUSES = [
  "EMPLOYED",
  "SELF_EMPLOYED",
  "CONTRACT",
  "UNEMPLOYED",
  "RETIRED",
] as const;

export const APPLICATION_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "UNDER_REVIEW",
  "APPROVED",
  "DECLINED",
  "WITHDRAWN",
  "EXPIRED",
] as const;

export const VENDOR_STATUSES = [
  "PROSPECT",
  "AGREEMENT_PENDING",
  "VERIFICATION_PENDING",
  "APPROVED",
  "ACTIVE",
  "SUSPENDED",
  "TERMINATED",
] as const;

export const BUSINESS_CATEGORIES = [
  "groceries",
  "pharmacy",
  "household",
  "personal_care",
  "other_essentials",
] as const;

export const BANK_VERIFICATION_STATUSES = ["UNVERIFIED", "VERIFIED", "MISMATCH", "FAILED"] as const;

export const BANK_APPROVAL_STATUSES = ["PENDING", "APPROVED", "REJECTED", "SUPERSEDED"] as const;

export const VENDOR_USER_ROLES = ["OWNER", "STAFF"] as const;

export const AGREEMENT_STATUSES = ["DRAFT", "SIGNED", "ACTIVE", "EXPIRED", "TERMINATED"] as const;

export const LOCATION_STATUSES = ["ACTIVE", "INACTIVE"] as const;

export const PURCHASE_REQUEST_STATUSES = [
  "AWAITING_CUSTOMER",
  "AUTHORISED",
  "DECLINED",
  "CANCELLED",
  "EXPIRED",
] as const;

export const TRANSACTION_STATUSES = [
  "CREATED",
  "AWAITING_CUSTOMER",
  "CUSTOMER_AUTHORISED",
  "CREDIT_RESERVED",
  "TRANSFER_PENDING",
  "TRANSFER_CONFIRMED",
  "AWAITING_HANDOVER",
  "COMPLETED",
  "TRANSFER_FAILED",
  "CANCELLED",
  "EXPIRED",
  "DISPUTED",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
] as const;

export const TRANSFER_STATUSES = ["PENDING", "CONFIRMED", "FAILED", "REVERSED"] as const;

export const RESERVATION_STATUSES = ["RESERVED", "CONSUMED", "RELEASED", "EXPIRED"] as const;

export const CREDIT_ACCOUNT_STATUSES = ["PENDING", "ACTIVE", "SUSPENDED", "CLOSED"] as const;

export const LEDGER_ACCOUNT_TYPES = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] as const;

export const LEDGER_JOURNAL_STATUSES = ["POSTED", "REVERSED"] as const;

export const JOURNAL_TYPES = [
  "PURCHASE",
  "VENDOR_TRANSFER",
  "REPAYMENT",
  "REFUND",
  "REVERSAL",
  "ADJUSTMENT",
] as const;

export const REFUND_STATUSES = [
  "REQUESTED",
  "APPROVED",
  "PROCESSING",
  "COMPLETED",
  "FAILED",
  "REJECTED",
] as const;

export const REPAYMENT_STATUSES = [
  "PENDING",
  "PROCESSING",
  "COMPLETED",
  "FAILED",
  "REVERSED",
] as const;

export const RECONCILIATION_STATUSES = ["RUNNING", "COMPLETED", "FAILED"] as const;

export const RECONCILIATION_KINDS = [
  "MISSING_INTERNAL",
  "MISSING_PROVIDER",
  "AMOUNT_MISMATCH",
  "STATUS_MISMATCH",
] as const;

export const NOTIFICATION_CHANNELS = ["SMS", "EMAIL", "IN_APP"] as const;

export const NOTIFICATION_STATUSES = ["QUEUED", "SENT", "FAILED", "SKIPPED"] as const;

export const userStatusEnum = pgEnum("user_status", USER_STATUSES);
export const verificationTypeEnum = pgEnum("verification_type", VERIFICATION_TYPES);
export const verificationStatusEnum = pgEnum("verification_status", VERIFICATION_STATUSES);
export const employmentStatusEnum = pgEnum("employment_status", EMPLOYMENT_STATUSES);
export const applicationStatusEnum = pgEnum("application_status", APPLICATION_STATUSES);
export const vendorStatusEnum = pgEnum("vendor_status", VENDOR_STATUSES);
export const businessCategoryEnum = pgEnum("business_category", BUSINESS_CATEGORIES);
export const bankVerificationStatusEnum = pgEnum(
  "bank_verification_status",
  BANK_VERIFICATION_STATUSES,
);
export const bankApprovalStatusEnum = pgEnum("bank_approval_status", BANK_APPROVAL_STATUSES);
export const vendorUserRoleEnum = pgEnum("vendor_user_role", VENDOR_USER_ROLES);
export const agreementStatusEnum = pgEnum("agreement_status", AGREEMENT_STATUSES);
export const locationStatusEnum = pgEnum("location_status", LOCATION_STATUSES);
export const purchaseRequestStatusEnum = pgEnum(
  "purchase_request_status",
  PURCHASE_REQUEST_STATUSES,
);
export const transactionStatusEnum = pgEnum("transaction_status", TRANSACTION_STATUSES);
export const transferStatusEnum = pgEnum("transfer_status", TRANSFER_STATUSES);
export const reservationStatusEnum = pgEnum("reservation_status", RESERVATION_STATUSES);
export const creditAccountStatusEnum = pgEnum("credit_account_status", CREDIT_ACCOUNT_STATUSES);
export const ledgerAccountTypeEnum = pgEnum("ledger_account_type", LEDGER_ACCOUNT_TYPES);
export const ledgerJournalStatusEnum = pgEnum("ledger_journal_status", LEDGER_JOURNAL_STATUSES);
export const journalTypeEnum = pgEnum("journal_type", JOURNAL_TYPES);
export const refundStatusEnum = pgEnum("refund_status", REFUND_STATUSES);
export const repaymentStatusEnum = pgEnum("repayment_status", REPAYMENT_STATUSES);
export const reconciliationStatusEnum = pgEnum(
  "reconciliation_status",
  RECONCILIATION_STATUSES,
);
export const reconciliationKindEnum = pgEnum("reconciliation_kind", RECONCILIATION_KINDS);
export const notificationChannelEnum = pgEnum("notification_channel", NOTIFICATION_CHANNELS);
export const notificationStatusEnum = pgEnum("notification_status", NOTIFICATION_STATUSES);

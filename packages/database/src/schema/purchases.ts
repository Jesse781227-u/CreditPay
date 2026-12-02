import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import {
  purchaseRequestStatusEnum,
  refundStatusEnum,
  reservationStatusEnum,
  transactionStatusEnum,
  transferStatusEnum,
} from "./enums";
import { users } from "./auth";
import { creditAccounts } from "./credit";
import { vendorBankAccounts, vendors } from "./vendors";

export const purchaseRequests = pgTable(
  "purchase_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    createdByVendorUserId: uuid("created_by_vendor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    amountKobo: integer("amount_kobo").notNull(),
    description: text("description").notNull(),
    receiptReference: text("receipt_reference"),
    status: purchaseRequestStatusEnum("status").notNull().default("AWAITING_CUSTOMER"),
    /** SHA-256 of the QR token. The raw token exists only on the vendor's screen. */
    qrTokenHash: text("qr_token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    declineReason: text("decline_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("purchase_requests_customer_idx").on(table.customerId, table.createdAt),
    index("purchase_requests_vendor_idx").on(table.vendorId, table.createdAt),
    index("purchase_requests_status_expires_idx").on(table.status, table.expiresAt),
    check("purchase_requests_amount_positive", sql`${table.amountKobo} > 0`),
  ],
);

export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique(),
    purchaseRequestId: uuid("purchase_request_id")
      .notNull()
      .unique()
      .references(() => purchaseRequests.id, { onDelete: "restrict" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    /** Settlement account in force at authorisation, pinned for this transaction. */
    vendorBankAccountId: uuid("vendor_bank_account_id")
      .notNull()
      .references(() => vendorBankAccounts.id, { onDelete: "restrict" }),
    amountKobo: integer("amount_kobo").notNull(),
    currency: text("currency").notNull().default("NGN"),
    status: transactionStatusEnum("status").notNull().default("CREATED"),
    /** Client-supplied key; a replay returns the original transaction. */
    idempotencyKey: text("idempotency_key").notNull().unique(),
    customerAuthorisedAt: timestamp("customer_authorised_at", { withTimezone: true }),
    /** Goods are expected by this time; a dispute freezes completion. */
    handoverDeadline: timestamp("handover_deadline", { withTimezone: true }),
    handoverConfirmedAt: timestamp("handover_confirmed_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("transactions_customer_idx").on(table.customerId, table.createdAt),
    index("transactions_vendor_idx").on(table.vendorId, table.createdAt),
    index("transactions_status_idx").on(table.status),
    check("transactions_amount_positive", sql`${table.amountKobo} > 0`),
    check("transactions_currency_ngn", sql`${table.currency} = 'NGN'`),
  ],
);

export const creditReservations = pgTable(
  "credit_reservations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creditAccountId: uuid("credit_account_id")
      .notNull()
      .references(() => creditAccounts.id, { onDelete: "restrict" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .unique()
      .references(() => transactions.id, { onDelete: "restrict" }),
    amountKobo: integer("amount_kobo").notNull(),
    status: reservationStatusEnum("status").notNull().default("RESERVED"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("credit_reservations_account_status_idx").on(table.creditAccountId, table.status),
    check("credit_reservations_amount_positive", sql`${table.amountKobo} > 0`),
  ],
);

export const vendorTransfers = pgTable(
  "vendor_transfers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique(),
    transactionId: uuid("transaction_id")
      .notNull()
      .unique()
      .references(() => transactions.id, { onDelete: "restrict" }),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    vendorBankAccountId: uuid("vendor_bank_account_id")
      .notNull()
      .references(() => vendorBankAccounts.id, { onDelete: "restrict" }),
    amountKobo: integer("amount_kobo").notNull(),
    provider: text("provider").notNull(),
    providerReference: text("provider_reference").unique(),
    /** Snapshot of the destination at initiation; never re-read from the frontend. */
    destinationBankCode: text("destination_bank_code").notNull(),
    destinationAccountLast4: text("destination_account_last4").notNull(),
    /** Version counter of the settlement account row used for this payout. */
    settlementAccountVersion: integer("settlement_account_version").notNull(),
    status: transferStatusEnum("status").notNull().default("PENDING"),
    failureReason: text("failure_reason"),
    initiatedBy: uuid("initiated_by").references(() => users.id, { onDelete: "set null" }),
    initiatedAt: timestamp("initiated_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("vendor_transfers_vendor_idx").on(table.vendorId, table.createdAt),
    index("vendor_transfers_status_idx").on(table.status),
    check("vendor_transfers_amount_positive", sql`${table.amountKobo} > 0`),
  ],
);

export const transferEvents = pgTable(
  "transfer_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transferId: uuid("transfer_id")
      .notNull()
      .references(() => vendorTransfers.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    eventType: text("event_type").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    status: transferStatusEnum("status").notNull(),
    payload: text("payload"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [
    // Provider webhooks are at-least-once. This constraint is the dedupe boundary.
    uniqueIndex("transfer_events_provider_event_unique").on(
      table.provider,
      table.providerEventId,
    ),
    index("transfer_events_transfer_idx").on(table.transferId),
  ],
);

export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "restrict" }),
    amountKobo: integer("amount_kobo").notNull(),
    reason: text("reason").notNull(),
    status: refundStatusEnum("status").notNull().default("REQUESTED"),
    providerReference: text("provider_reference"),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("refunds_transaction_idx").on(table.transactionId),
    check("refunds_amount_positive", sql`${table.amountKobo} > 0`),
  ],
);

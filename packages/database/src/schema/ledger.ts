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
import { journalTypeEnum, ledgerAccountTypeEnum, ledgerJournalStatusEnum, repaymentStatusEnum } from "./enums";
import { users } from "./auth";
import { refunds, transactions } from "./purchases";

/**
 * Chart of accounts. Customer-specific balances use per-customer sub-accounts whose
 * code embeds the customer id, so the global code stays unique.
 */
export const ledgerAccounts = pgTable(
  "ledger_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    accountType: ledgerAccountTypeEnum("account_type").notNull(),
    currency: text("currency").notNull().default("NGN"),
    /** Null for control accounts, set for per-customer sub-accounts. */
    customerId: uuid("customer_id").references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("ledger_accounts_type_idx").on(table.accountType),
    index("ledger_accounts_customer_idx").on(table.customerId),
    check("ledger_accounts_currency_ngn", sql`${table.currency} = 'NGN'`),
  ],
);

export const repayments = pgTable(
  "repayments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    providerReference: text("provider_reference").unique(),
    amountKobo: integer("amount_kobo").notNull(),
    status: repaymentStatusEnum("status").notNull().default("PENDING"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    index("repayments_user_idx").on(table.userId, table.createdAt),
    check("repayments_amount_positive", sql`${table.amountKobo} > 0`),
  ],
);

export const ledgerJournals = pgTable(
  "ledger_journals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique(),
    journalType: journalTypeEnum("journal_type").notNull(),
    description: text("description").notNull(),
    status: ledgerJournalStatusEnum("status").notNull().default("POSTED"),
    reversalOfJournalId: uuid("reversal_of_journal_id"),
    transactionId: uuid("transaction_id").references(() => transactions.id, {
      onDelete: "restrict",
    }),
    repaymentId: uuid("repayment_id").references(() => repayments.id, { onDelete: "restrict" }),
    refundId: uuid("refund_id").references(() => refunds.id, { onDelete: "restrict" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ledger_journals_transaction_unique")
      .on(table.transactionId)
      .where(sql`${table.journalType} = 'PURCHASE'`),
    index("ledger_journals_type_idx").on(table.journalType, table.postedAt),
  ],
);

export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    journalId: uuid("journal_id")
      .notNull()
      .references(() => ledgerJournals.id, { onDelete: "restrict" }),
    ledgerAccountId: uuid("ledger_account_id")
      .notNull()
      .references(() => ledgerAccounts.id, { onDelete: "restrict" }),
    debitKobo: integer("debit_kobo").notNull().default(0),
    creditKobo: integer("credit_kobo").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("ledger_entries_journal_idx").on(table.journalId),
    index("ledger_entries_account_idx").on(table.ledgerAccountId),
    check("ledger_entries_non_negative", sql`${table.debitKobo} >= 0 and ${table.creditKobo} >= 0`),
    // A line is either a debit or a credit, never both, never neither.
    check(
      "ledger_entries_single_sided",
      sql`(${table.debitKobo} > 0 and ${table.creditKobo} = 0) or (${table.creditKobo} > 0 and ${table.debitKobo} = 0)`,
    ),
  ],
);

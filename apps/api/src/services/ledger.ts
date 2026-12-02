import { and, eq, sql } from "drizzle-orm";
import type { DbLike } from "@creditpay/database";
import { ledgerAccounts, ledgerEntries, ledgerJournals } from "@creditpay/database";
import { DomainError, newReference } from "@creditpay/shared";

export const CONTROL_ACCOUNTS = {
  VENDOR_PAYABLE: { name: "Vendor payable control", type: "LIABILITY" as const },
  VENDOR_RECEIVABLE: { name: "Vendor receivable (refunds)", type: "ASSET" as const },
  PAYMENT_PROVIDER_CLEARING: { name: "Payment provider clearing", type: "LIABILITY" as const },
  REPAYMENT_CLEARING: { name: "Repayment clearing", type: "LIABILITY" as const },
  REFUND_LIABILITY: { name: "Refund liability", type: "LIABILITY" as const },
  FEE_INCOME: { name: "Fees and adjustments", type: "INCOME" as const },
  VENDOR_TRANSFER_CLEARING: { name: "Vendor transfer clearing", type: "LIABILITY" as const },
} as const;

export const customerReceivableCode = (customerId: string) => `CUSTOMER_RECEIVABLE:${customerId}`;
export const vendorPayableCode = (vendorId: string) => `VENDOR_PAYABLE:${vendorId}`;

export interface JournalLine {
  accountCode: string;
  accountName: string;
  accountType: "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
  customerId?: string;
  debitKobo?: number;
  creditKobo?: number;
}

export interface PostJournalInput {
  journalType: "PURCHASE" | "VENDOR_TRANSFER" | "REPAYMENT" | "REFUND" | "REVERSAL" | "ADJUSTMENT";
  description: string;
  lines: JournalLine[];
  transactionId?: string;
  repaymentId?: string;
  refundId?: string;
  createdBy?: string;
  reference?: string;
}

async function ensureAccount(db: DbLike, line: JournalLine): Promise<string> {
  const existing = await db
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(eq(ledgerAccounts.code, line.accountCode))
    .limit(1);
  if (existing[0]) return existing[0].id;

  const inserted = await db
    .insert(ledgerAccounts)
    .values({
      code: line.accountCode,
      name: line.accountName,
      accountType: line.accountType,
      customerId: line.customerId ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: ledgerAccounts.id });
  if (inserted[0]) return inserted[0].id;

  const raced = await db
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(eq(ledgerAccounts.code, line.accountCode))
    .limit(1);
  if (!raced[0]) throw new DomainError("INTERNAL", `Ledger account ${line.accountCode} vanished`);
  return raced[0].id;
}

/**
 * Post one balanced journal. This is the only way money enters the ledger.
 * The caller's database transaction is the unit of atomicity: a journal is either
 * fully written with its entries or not at all.
 */
export async function postJournal(
  db: DbLike,
  input: PostJournalInput,
): Promise<{ journalId: string; reference: string }> {
  const debitTotal = input.lines.reduce((total, line) => total + (line.debitKobo ?? 0), 0);
  const creditTotal = input.lines.reduce((total, line) => total + (line.creditKobo ?? 0), 0);

  if (debitTotal !== creditTotal) {
    throw new DomainError("INTERNAL", "Journal is not balanced", {
      debitTotal,
      creditTotal,
    });
  }
  if (debitTotal <= 0) throw new DomainError("INTERNAL", "Journal must move a positive amount");

  for (const line of input.lines) {
    const debit = line.debitKobo ?? 0;
    const credit = line.creditKobo ?? 0;
    if (debit < 0 || credit < 0) throw new DomainError("INTERNAL", "Negative ledger line");
    if (debit > 0 && credit > 0) {
      throw new DomainError("INTERNAL", "A ledger line cannot be both debit and credit");
    }
    if (debit === 0 && credit === 0) {
      throw new DomainError("INTERNAL", "A ledger line must move a non-zero amount");
    }
  }

  if (input.transactionId && input.journalType === "PURCHASE") {
    const duplicate = await db
      .select({ id: ledgerJournals.id })
      .from(ledgerJournals)
      .where(
        and(
          eq(ledgerJournals.transactionId, input.transactionId),
          eq(ledgerJournals.journalType, "PURCHASE"),
        ),
      )
      .limit(1);
    if (duplicate[0]) {
      throw new DomainError("CONFLICT", "A purchase journal already exists for this transaction");
    }
  }

  const reference = input.reference ?? newReference("JN");
  const [journal] = await db
    .insert(ledgerJournals)
    .values({
      reference,
      journalType: input.journalType,
      description: input.description,
      transactionId: input.transactionId ?? null,
      repaymentId: input.repaymentId ?? null,
      refundId: input.refundId ?? null,
      createdBy: input.createdBy ?? null,
    })
    .returning({ id: ledgerJournals.id });
  if (!journal) throw new DomainError("INTERNAL", "Could not create journal");

  for (const line of input.lines) {
    const accountId = await ensureAccount(db, line);
    await db.insert(ledgerEntries).values({
      journalId: journal.id,
      ledgerAccountId: accountId,
      debitKobo: line.debitKobo ?? 0,
      creditKobo: line.creditKobo ?? 0,
    });
  }

  return { journalId: journal.id, reference };
}

/** Balance of a single account: debits minus credits. */
export async function accountBalance(db: DbLike, code: string): Promise<number> {
  const rows = await db
    .select({
      debit: sql<string>`coalesce(sum(${ledgerEntries.debitKobo}), 0)::text`,
      credit: sql<string>`coalesce(sum(${ledgerEntries.creditKobo}), 0)::text`,
    })
    .from(ledgerEntries)
    .innerJoin(ledgerAccounts, eq(ledgerEntries.ledgerAccountId, ledgerAccounts.id))
    .where(eq(ledgerAccounts.code, code));

  const row = rows[0];
  return Number(row?.debit ?? 0) - Number(row?.credit ?? 0);
}

/** Global invariant check used by tests and the reconciliation job. */
export async function ledgerTotals(
  db: DbLike,
): Promise<{ debitKobo: number; creditKobo: number; difference: number }> {
  const rows = await db
    .select({
      debit: sql<string>`coalesce(sum(${ledgerEntries.debitKobo}), 0)::text`,
      credit: sql<string>`coalesce(sum(${ledgerEntries.creditKobo}), 0)::text`,
    })
    .from(ledgerEntries);
  const debitKobo = Number(rows[0]?.debit ?? 0);
  const creditKobo = Number(rows[0]?.credit ?? 0);
  return { debitKobo, creditKobo, difference: debitKobo - creditKobo };
}

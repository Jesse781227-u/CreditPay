import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database, DbLike } from "@creditpay/database";
import {
  creditReservations,
  notifications,
  transactions,
  transferEvents,
  vendorBankAccounts,
  vendorTransfers,
  vendors,
} from "@creditpay/database";
import {
  DomainError,
  isSettlementAccountUsable,
  isVendorEligible,
  newReference,
  assertTransactionTransition,
} from "@creditpay/shared";
import type { AppDependencies } from "../config";
import { decryptSecret } from "../lib/crypto";
import { recordAudit } from "./audit";
import { customerReceivableCode, postJournal, vendorPayableCode } from "./ledger";

export interface WebhookOutcome {
  duplicate: boolean;
  handled: boolean;
  transferId?: string;
}

async function settlementAccountVersion(db: DbLike, vendorId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(vendorBankAccounts)
    .where(
      and(
        eq(vendorBankAccounts.vendorId, vendorId),
        inArray(vendorBankAccounts.approvalStatus, ["APPROVED", "SUPERSEDED"]),
      ),
    );
  return Number(row?.total ?? 1);
}

/**
 * Move money to the vendor's pinned settlement account.
 *
 * Idempotent by construction: one transfer row per transaction (unique index), and the
 * provider is keyed by our own reference. If the provider call fails we leave the
 * transfer PENDING rather than FAILED, because an unanswered request is not a failure.
 */
export async function initiateTransfer(
  db: Database,
  deps: AppDependencies,
  transactionId: string,
  initiatedBy: string | null,
): Promise<typeof vendorTransfers.$inferSelect> {
  const [transaction] = await db
    .select()
    .from(transactions)
    .where(eq(transactions.id, transactionId))
    .limit(1);
  if (!transaction) throw new DomainError("NOT_FOUND", "Transaction not found");

  const [existing] = await db
    .select()
    .from(vendorTransfers)
    .where(eq(vendorTransfers.transactionId, transactionId))
    .limit(1);
  if (existing) return existing;

  if (transaction.status !== "CREDIT_RESERVED") {
    throw new DomainError("INVALID_TRANSITION", `Cannot transfer from ${transaction.status}`);
  }

  const [vendor] = await db
    .select()
    .from(vendors)
    .where(eq(vendors.id, transaction.vendorId))
    .limit(1);
  if (!vendor) throw new DomainError("NOT_FOUND", "Vendor not found");
  if (!isVendorEligible(vendor.status)) {
    throw new DomainError("VENDOR_NOT_ELIGIBLE", "Vendor is no longer eligible for payouts", {
      status: vendor.status,
    });
  }

  // Destination comes from the pinned, approved record — never from the request body.
  const [bank] = await db
    .select()
    .from(vendorBankAccounts)
    .where(eq(vendorBankAccounts.id, transaction.vendorBankAccountId))
    .limit(1);
  if (!bank) throw new DomainError("VENDOR_BANK_ACCOUNT_NOT_VERIFIED", "Settlement account missing");

  if (!isSettlementAccountUsable(bank)) {
    throw new DomainError(
      "VENDOR_BANK_ACCOUNT_NOT_VERIFIED",
      "Settlement account is not currently approved for payouts",
    );
  }

  const [current] = await db
    .select({ id: vendorBankAccounts.id })
    .from(vendorBankAccounts)
    .where(
      and(
        eq(vendorBankAccounts.vendorId, vendor.id),
        eq(vendorBankAccounts.approvalStatus, "APPROVED"),
        sql`${vendorBankAccounts.supersededAt} is null`,
      ),
    )
    .limit(1);
  if (!current || current.id !== bank.id) {
    throw new DomainError(
      "VENDOR_BANK_ACCOUNT_NOT_VERIFIED",
      "The vendor settlement account changed after authorisation; the customer must re-authorise",
    );
  }

  const accountNumber = await decryptSecret(
    bank.accountNumberEncrypted,
    deps.config.bankEncryptionKey,
  );
  const version = await settlementAccountVersion(db, vendor.id);

  let transfer: typeof vendorTransfers.$inferSelect;
  try {
    transfer = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(vendorTransfers)
        .values({
          reference: newReference("TR"),
          transactionId: transaction.id,
          vendorId: vendor.id,
          vendorBankAccountId: bank.id,
          amountKobo: transaction.amountKobo,
          provider: deps.payments.name,
          destinationBankCode: bank.bankCode,
          destinationAccountLast4: bank.accountNumberLast4,
          settlementAccountVersion: version,
          status: "PENDING",
          initiatedBy,
        })
        .returning();
      if (!created) throw new DomainError("INTERNAL", "Transfer could not be created");

      const [moved] = await tx
        .update(transactions)
        .set({ status: "TRANSFER_PENDING", updatedAt: new Date() })
        .where(and(eq(transactions.id, transaction.id), eq(transactions.status, "CREDIT_RESERVED")))
        .returning({ id: transactions.id });
      if (!moved) throw new DomainError("CONFLICT", "Transaction is no longer transferable");

      await recordAudit(tx, {
        actorId: initiatedBy,
        action: "transfer.initiated",
        resourceType: "vendor_transfer",
        resourceId: created.id,
        metadata: {
          transactionId: transaction.id,
          vendorId: vendor.id,
          amountKobo: transaction.amountKobo,
          settlementAccountVersion: version,
        },
      });

      return created;
    });
  } catch (error) {
    // Lost a race to another initiator: return the winner's row.
    const [raced] = await db
      .select()
      .from(vendorTransfers)
      .where(eq(vendorTransfers.transactionId, transactionId))
      .limit(1);
    if (raced) return raced;
    throw error;
  }

  let result: import("../integrations/payments/provider").TransferResult;
  try {
    result = await deps.payments.initiateTransfer({
      reference: transfer.reference,
      amountKobo: transfer.amountKobo,
      bankCode: bank.bankCode,
      accountNumber,
      accountName: bank.accountName,
      narration: `Purchase ${transaction.reference}`,
      metadata: { transactionId: transaction.id, vendorId: vendor.id },
    });
  } catch {
    // Unknown outcome. Never assume failure: leave PENDING for reconciliation.
    return transfer;
  }

  if (result.status === "SUCCESS") {
    await confirmTransfer(db, deps, {
      transferId: transfer.id,
      providerReference: result.providerReference,
      provider: deps.payments.name,
      providerEventId: null,
      payload: null,
    });
  } else if (result.status === "FAILED") {
    await failTransfer(db, deps, {
      transferId: transfer.id,
      providerReference: result.providerReference,
      provider: deps.payments.name,
      reason: result.failureReason ?? "Provider rejected the transfer",
      providerEventId: null,
      payload: null,
    });
  } else {
    await db
      .update(vendorTransfers)
      .set({ providerReference: result.providerReference, updatedAt: new Date() })
      .where(eq(vendorTransfers.id, transfer.id));
  }

  const [latest] = await db
    .select()
    .from(vendorTransfers)
    .where(eq(vendorTransfers.id, transfer.id))
    .limit(1);
  return latest ?? transfer;
}

export interface TransferConfirmation {
  transferId: string;
  providerReference: string;
  provider: string;
  providerEventId: string | null;
  payload: string | null;
}

export async function confirmTransfer(
  db: Database,
  _deps: AppDependencies,
  input: TransferConfirmation,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [transfer] = await tx
      .select()
      .from(vendorTransfers)
      .where(eq(vendorTransfers.id, input.transferId))
      .for("update");
    if (!transfer) throw new DomainError("NOT_FOUND", "Transfer not found");
    if (transfer.status === "CONFIRMED") return;
    if (transfer.status === "FAILED") {
      throw new DomainError(
        "CONFLICT",
        "Transfer was marked failed; confirm via reconciliation before reposting",
      );
    }

    const now = new Date();
    await tx
      .update(vendorTransfers)
      .set({
        status: "CONFIRMED",
        providerReference: input.providerReference,
        confirmedAt: now,
        updatedAt: now,
      })
      .where(eq(vendorTransfers.id, transfer.id));

    const [transaction] = await tx
      .select()
      .from(transactions)
      .where(eq(transactions.id, transfer.transactionId))
      .for("update");
    if (!transaction) throw new DomainError("NOT_FOUND", "Transaction not found");

    assertTransactionTransition(transaction.status, "TRANSFER_CONFIRMED");
    assertTransactionTransition("TRANSFER_CONFIRMED", "AWAITING_HANDOVER");

    await tx
      .update(transactions)
      .set({ status: "AWAITING_HANDOVER", updatedAt: now })
      .where(eq(transactions.id, transaction.id));

    await tx
      .update(creditReservations)
      .set({ status: "CONSUMED", consumedAt: now })
      .where(eq(creditReservations.transactionId, transaction.id));

    // Purchase obligation: customer owes the platform.
    await postJournal(tx, {
      journalType: "PURCHASE",
      description: `Purchase ${transaction.reference} at vendor ${transfer.vendorId}`,
      transactionId: transaction.id,
      lines: [
        {
          accountCode: customerReceivableCode(transaction.customerId),
          accountName: `Customer receivable ${transaction.customerId}`,
          accountType: "ASSET",
          customerId: transaction.customerId,
          debitKobo: transaction.amountKobo,
        },
        {
          accountCode: vendorPayableCode(transaction.vendorId),
          accountName: `Vendor payable ${transaction.vendorId}`,
          accountType: "LIABILITY",
          creditKobo: transaction.amountKobo,
        },
      ],
    });

    // Settlement of that payable to the vendor through the payment provider.
    await postJournal(tx, {
      journalType: "VENDOR_TRANSFER",
      description: `Vendor payout ${transfer.reference}`,
      transactionId: transaction.id,
      lines: [
        {
          accountCode: vendorPayableCode(transaction.vendorId),
          accountName: `Vendor payable ${transaction.vendorId}`,
          accountType: "LIABILITY",
          debitKobo: transaction.amountKobo,
        },
        {
          accountCode: "PAYMENT_PROVIDER_CLEARING",
          accountName: "Payment provider clearing",
          accountType: "LIABILITY",
          creditKobo: transaction.amountKobo,
        },
      ],
    });

    await recordAudit(tx, {
      actorId: null,
      action: "transfer.confirmed",
      resourceType: "vendor_transfer",
      resourceId: transfer.id,
      metadata: {
        transactionId: transaction.id,
        providerReference: input.providerReference,
        provider: input.provider,
        providerEventId: input.providerEventId,
      },
    });

    if (input.providerEventId) {
      await tx
        .update(transferEvents)
        .set({ processedAt: now })
        .where(
          and(
            eq(transferEvents.provider, input.provider),
            eq(transferEvents.providerEventId, input.providerEventId),
          ),
        );
    }

    await tx
      .insert(notifications)
      .values({
        userId: transaction.customerId,
        channel: "IN_APP",
        template: "purchase_confirmed",
        payload: {
          transactionId: transaction.id,
          reference: transaction.reference,
          amountKobo: transaction.amountKobo,
        },
        dedupeKey: `purchase_confirmed:${transaction.id}`,
      })
      .onConflictDoNothing();
  });
}

export async function failTransfer(
  db: Database,
  _deps: AppDependencies,
  input: {
    transferId: string;
    providerReference?: string;
    provider: string;
    reason: string;
    providerEventId: string | null;
    payload: string | null;
  },
): Promise<void> {
  await db.transaction(async (tx) => {
    const [transfer] = await tx
      .select()
      .from(vendorTransfers)
      .where(eq(vendorTransfers.id, input.transferId))
      .for("update");
    if (!transfer) throw new DomainError("NOT_FOUND", "Transfer not found");
    if (transfer.status === "CONFIRMED") {
      throw new DomainError("CONFLICT", "A confirmed transfer cannot be failed");
    }
    if (transfer.status === "FAILED") return;

    const now = new Date();
    await tx
      .update(vendorTransfers)
      .set({
        status: "FAILED",
        failureReason: input.reason,
        ...(input.providerReference ? { providerReference: input.providerReference } : {}),
        updatedAt: now,
      })
      .where(eq(vendorTransfers.id, transfer.id));

    const [transaction] = await tx
      .select()
      .from(transactions)
      .where(eq(transactions.id, transfer.transactionId))
      .for("update");
    if (!transaction) throw new DomainError("NOT_FOUND", "Transaction not found");

    assertTransactionTransition(transaction.status, "TRANSFER_FAILED");
    await tx
      .update(transactions)
      .set({ status: "TRANSFER_FAILED", failureReason: input.reason, updatedAt: now })
      .where(eq(transactions.id, transaction.id));

    // The purchase never happened: release the hold so the customer can spend again.
    await tx
      .update(creditReservations)
      .set({ status: "RELEASED", releasedAt: now })
      .where(
        and(
          eq(creditReservations.transactionId, transaction.id),
          eq(creditReservations.status, "RESERVED"),
        ),
      );

    await recordAudit(tx, {
      actorId: null,
      action: "transfer.failed",
      resourceType: "vendor_transfer",
      resourceId: transfer.id,
      metadata: {
        transactionId: transaction.id,
        reason: input.reason,
        provider: input.provider,
        providerEventId: input.providerEventId,
      },
    });

    if (input.providerEventId) {
      await tx
        .update(transferEvents)
        .set({ processedAt: now })
        .where(
          and(
            eq(transferEvents.provider, input.provider),
            eq(transferEvents.providerEventId, input.providerEventId),
          ),
        );
    }
  });
}

/**
 * Authenticated, at-least-once provider webhook. The unique (provider, event id) row is
 * the dedupe boundary: a replay inserts nothing and returns `duplicate: true`.
 */
export async function handleTransferWebhook(
  db: Database,
  deps: AppDependencies,
  providerName: string,
  rawBody: string,
  headers: Record<string, string>,
): Promise<WebhookOutcome> {
  if (providerName !== deps.payments.name) {
    throw new DomainError("NOT_FOUND", "Unknown transfer provider");
  }
  const authentic = await deps.payments.verifyWebhook(rawBody, headers);
  if (!authentic) throw new DomainError("UNAUTHENTICATED", "Invalid webhook signature");

  const event = JSON.parse(rawBody) as {
    id: string;
    reference: string;
    status: "SUCCESS" | "FAILED" | "PENDING";
    amountKobo?: number;
    reason?: string;
  };
  if (!event.id || !event.reference || !event.status) {
    throw new DomainError("VALIDATION_FAILED", "Malformed webhook payload");
  }

  const [transfer] = await db
    .select()
    .from(vendorTransfers)
    .where(eq(vendorTransfers.providerReference, event.reference))
    .limit(1);
  // Unknown reference: let the provider retry rather than acknowledging a payout we
  // cannot see.
  if (!transfer) throw new DomainError("NOT_FOUND", "Transfer not found for provider reference");

  const inserted = await db
    .insert(transferEvents)
    .values({
      transferId: transfer.id,
      provider: providerName,
      eventType: `transfer.${event.status.toLowerCase()}`,
      providerEventId: event.id,
      status:
        event.status === "SUCCESS" ? "CONFIRMED" : event.status === "FAILED" ? "FAILED" : "PENDING",
      payload: rawBody,
    })
    .onConflictDoNothing()
    .returning({ id: transferEvents.id });

  if (!inserted[0]) return { duplicate: true, handled: false };

  if (event.amountKobo !== undefined && event.amountKobo !== transfer.amountKobo) {
    // Do not move state on an amount mismatch; flag it for reconciliation and stop the
    // provider retrying the same event.
    await db
      .update(transferEvents)
      .set({ processedAt: new Date() })
      .where(eq(transferEvents.id, inserted[0].id));
    throw new DomainError("AMOUNT_MISMATCH", "Webhook amount does not match the transfer", {
      expected: transfer.amountKobo,
      received: event.amountKobo,
    });
  }

  if (transfer.status === "CONFIRMED" || transfer.status === "FAILED") {
    await db
      .update(transferEvents)
      .set({ processedAt: new Date() })
      .where(eq(transferEvents.id, inserted[0].id));
    return { duplicate: false, handled: false, transferId: transfer.id };
  }

  if (event.status === "SUCCESS") {
    await confirmTransfer(db, deps, {
      transferId: transfer.id,
      providerReference: event.reference,
      provider: providerName,
      providerEventId: event.id,
      payload: rawBody,
    });
  } else if (event.status === "FAILED") {
    await failTransfer(db, deps, {
      transferId: transfer.id,
      providerReference: event.reference,
      provider: providerName,
      reason: event.reason ?? "Provider reported failure",
      providerEventId: event.id,
      payload: rawBody,
    });
  }

  return { duplicate: false, handled: true, transferId: transfer.id };
}

export async function listTransfers(
  db: DbLike,
  filters: { status?: "PENDING" | "CONFIRMED" | "FAILED" | "REVERSED"; limit: number; offset: number },
) {
  const rows = await db
    .select({
      id: vendorTransfers.id,
      reference: vendorTransfers.reference,
      transactionId: vendorTransfers.transactionId,
      vendorId: vendorTransfers.vendorId,
      vendorName: vendors.businessName,
      amountKobo: vendorTransfers.amountKobo,
      status: vendorTransfers.status,
      providerReference: vendorTransfers.providerReference,
      initiatedAt: vendorTransfers.initiatedAt,
      confirmedAt: vendorTransfers.confirmedAt,
    })
    .from(vendorTransfers)
    .innerJoin(vendors, eq(vendorTransfers.vendorId, vendors.id))
    .where(filters.status ? eq(vendorTransfers.status, filters.status) : undefined)
    .orderBy(desc(vendorTransfers.initiatedAt))
    .limit(filters.limit)
    .offset(filters.offset);
  return rows;
}

export async function getTransfer(db: DbLike, transferId: string) {
  const [row] = await db
    .select()
    .from(vendorTransfers)
    .where(eq(vendorTransfers.id, transferId))
    .limit(1);
  if (!row) throw new DomainError("NOT_FOUND", "Transfer not found");
  return row;
}

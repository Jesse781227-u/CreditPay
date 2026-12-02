import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database, DbLike } from "@creditpay/database";
import {
  creditReservations,
  purchaseRequests,
  transactions,
  users,
  vendorUsers,
  vendors,
} from "@creditpay/database";
import {
  DomainError,
  newReference,
  randomToken,
  type AuthorisePurchaseInput,
  type CreatePurchaseRequestInput,
} from "@creditpay/shared";
import type { AppConfig, AuthUser } from "../config";
import { sha256Hex } from "../lib/crypto";
import { recordAudit } from "./audit";
import { assertSpendable, getCreditPosition, lockCreditAccount } from "./credit";
import { assertVendorCanTransact, vendorIdForUser } from "./vendors";

export interface PurchaseRequestView {
  id: string;
  reference: string;
  vendorId: string;
  vendorName: string;
  amountKobo: number;
  description: string;
  status: string;
  expiresAt: string;
}

export interface CreatePurchaseRequestResult {
  request: PurchaseRequestView;
  /** Displayed as a QR code by the vendor. Never persisted in plaintext. */
  qrToken: string;
}

function toRequestView(
  request: typeof purchaseRequests.$inferSelect,
  vendorName: string,
): PurchaseRequestView {
  return {
    id: request.id,
    reference: request.reference,
    vendorId: request.vendorId,
    vendorName,
    amountKobo: request.amountKobo,
    description: request.description,
    status: request.status,
    expiresAt: request.expiresAt.toISOString(),
  };
}

async function resolveCustomer(db: DbLike, input: CreatePurchaseRequestInput) {
  if (input.customerReference) {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.reference, input.customerReference.trim().toUpperCase()))
      .limit(1);
    return user ?? null;
  }
  if (input.customerPhone) {
    const [user] = await db.select().from(users).where(eq(users.phone, input.customerPhone)).limit(1);
    return user ?? null;
  }
  throw new DomainError("VALIDATION_FAILED", "A customer reference or phone number is required");
}

export async function createPurchaseRequest(
  db: Database,
  config: AppConfig,
  actor: AuthUser,
  input: CreatePurchaseRequestInput,
): Promise<CreatePurchaseRequestResult> {
  const vendorId = actor.vendorId ?? (await vendorIdForUser(db, actor.id));
  if (!vendorId) throw new DomainError("FORBIDDEN", "User is not associated with a vendor");

  await assertVendorCanTransact(db, vendorId);

  if (input.amountKobo > config.maxPurchaseAmountKobo) {
    throw new DomainError("VALIDATION_FAILED", "Amount exceeds the per-purchase limit");
  }

  const customer = await resolveCustomer(db, input);
  if (!customer) {
    // Do not reveal whether the reference exists.
    throw new DomainError("NOT_FOUND", "Customer could not be found");
  }
  if (customer.status === "SUSPENDED" || customer.status === "CLOSED") {
    throw new DomainError("CONFLICT", "Customer account is not permitted to transact");
  }

  const qrToken = randomToken(24);
  const qrTokenHash = await sha256Hex(qrToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.purchaseRequestTtlSeconds * 1000);

  const [vendor] = await db
    .select({ businessName: vendors.businessName })
    .from(vendors)
    .where(eq(vendors.id, vendorId))
    .limit(1);

  const [request] = await db
    .insert(purchaseRequests)
    .values({
      reference: newReference("PR"),
      customerId: customer.id,
      vendorId,
      createdByVendorUserId: actor.id,
      amountKobo: input.amountKobo,
      description: input.description,
      receiptReference: input.receiptReference ?? null,
      status: "AWAITING_CUSTOMER",
      qrTokenHash,
      expiresAt,
    })
    .returning();
  if (!request) throw new DomainError("INTERNAL", "Purchase request could not be created");

  await recordAudit(db, {
    actorId: actor.id,
    actorRole: actor.roles.join(","),
    action: "purchase_request.created",
    resourceType: "purchase_request",
    resourceId: request.id,
    metadata: {
      vendorId,
      amountKobo: request.amountKobo,
      expiresAt: expiresAt.toISOString(),
    },
  });

  return {
    request: toRequestView(request, vendor?.businessName ?? "Vendor"),
    qrToken,
  };
}

export async function getPurchaseRequestForVendor(
  db: DbLike,
  actor: AuthUser,
  requestId: string,
): Promise<PurchaseRequestView & { transferStatus: string | null; transactionId: string | null }> {
  const vendorId = actor.vendorId ?? (await vendorIdForUser(db, actor.id));
  const [request] = await db
    .select()
    .from(purchaseRequests)
    .where(and(eq(purchaseRequests.id, requestId), eq(purchaseRequests.vendorId, vendorId ?? "")))
    .limit(1);
  if (!request) throw new DomainError("NOT_FOUND", "Purchase request not found");

  const [txn] = await db
    .select({ id: transactions.id, status: transactions.status })
    .from(transactions)
    .where(eq(transactions.purchaseRequestId, request.id))
    .limit(1);

  return {
    ...toRequestView(request, ""),
    transactionId: txn?.id ?? null,
    transferStatus: txn?.status ?? null,
  };
}

export async function cancelPurchaseRequest(
  db: Database,
  actor: AuthUser,
  requestId: string,
): Promise<PurchaseRequestView> {
  return db.transaction(async (tx) => {
    const vendorId = actor.vendorId ?? (await vendorIdForUser(tx, actor.id));
    const [request] = await tx
      .select()
      .from(purchaseRequests)
      .where(and(eq(purchaseRequests.id, requestId), eq(purchaseRequests.vendorId, vendorId ?? "")))
      .for("update");
    if (!request) throw new DomainError("NOT_FOUND", "Purchase request not found");
    if (request.status !== "AWAITING_CUSTOMER") {
      throw new DomainError("PURCHASE_REQUEST_NOT_PENDING", "Request is no longer cancellable");
    }

    const [updated] = await tx
      .update(purchaseRequests)
      .set({ status: "CANCELLED", cancelledAt: new Date(), updatedAt: new Date() })
      .where(eq(purchaseRequests.id, requestId))
      .returning();
    if (!updated) throw new DomainError("INTERNAL", "Cancel failed");

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: "purchase_request.cancelled",
      resourceType: "purchase_request",
      resourceId: requestId,
    });

    return toRequestView(updated, "");
  });
}

export interface AuthoriseResult {
  transaction: typeof transactions.$inferSelect;
  replayed: boolean;
  position: { availableKobo: number; outstandingKobo: number; approvedLimitKobo: number };
}

/**
 * The single most important write in the system: customer consent becomes a pinned
 * transaction plus a credit reservation, atomically, once.
 */
export async function authorisePurchase(
  db: Database,
  config: AppConfig,
  actor: AuthUser,
  input: AuthorisePurchaseInput,
  context: { ip?: string | null; userAgent?: string | null } = {},
): Promise<AuthoriseResult> {
  const now = new Date();

  let request: typeof purchaseRequests.$inferSelect | undefined;
  if (input.reference) {
    [request] = await db
      .select()
      .from(purchaseRequests)
      .where(eq(purchaseRequests.reference, input.reference.trim().toUpperCase()))
      .limit(1);
  } else if (input.qrToken) {
    const hash = await sha256Hex(input.qrToken);
    [request] = await db
      .select()
      .from(purchaseRequests)
      .where(eq(purchaseRequests.qrTokenHash, hash))
      .limit(1);
  } else {
    throw new DomainError("VALIDATION_FAILED", "A reference or QR token is required");
  }

  if (!request) throw new DomainError("NOT_FOUND", "Purchase request not found");
  if (request.customerId !== actor.id) {
    throw new DomainError(
      "CUSTOMER_SELF_AUTHORISATION_ONLY",
      "A purchase can only be authorised by the customer it belongs to",
    );
  }

  // Replay of the same request returns the original effect rather than a new one.
  const [existing] = await db
    .select()
    .from(transactions)
    .where(eq(transactions.idempotencyKey, input.idempotencyKey))
    .limit(1);
  if (existing) {
    if (existing.purchaseRequestId !== request.id || existing.amountKobo !== input.amountKobo) {
      throw new DomainError(
        "IDEMPOTENCY_MISMATCH",
        "This idempotency key was already used for a different purchase",
      );
    }
    const position = await getCreditPosition(db, actor.id, now);
    return {
      transaction: existing,
      replayed: true,
      position: {
        availableKobo: position.availableKobo,
        outstandingKobo: position.outstandingKobo,
        approvedLimitKobo: position.approvedLimitKobo,
      },
    };
  }

  if (request.status === "AWAITING_CUSTOMER" && request.expiresAt.getTime() <= now.getTime()) {
    await db
      .update(purchaseRequests)
      .set({ status: "EXPIRED", updatedAt: now })
      .where(and(eq(purchaseRequests.id, request.id), eq(purchaseRequests.status, "AWAITING_CUSTOMER")));
    throw new DomainError("PURCHASE_REQUEST_EXPIRED", "This purchase request has expired");
  }
  if (request.status !== "AWAITING_CUSTOMER") {
    throw new DomainError("PURCHASE_REQUEST_NOT_PENDING", "Purchase request is not awaiting authorisation", {
      status: request.status,
    });
  }
  // The amount the customer saw must be the amount the vendor asked for.
  if (request.amountKobo !== input.amountKobo) {
    throw new DomainError("AMOUNT_MISMATCH", "The authorised amount does not match the request", {
      requestAmountKobo: request.amountKobo,
      authorisedAmountKobo: input.amountKobo,
    });
  }

  try {
    const transaction = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(purchaseRequests)
        .where(eq(purchaseRequests.id, request.id))
        .for("update");
      if (!locked) throw new DomainError("NOT_FOUND", "Purchase request not found");
      if (locked.status !== "AWAITING_CUSTOMER") {
        throw new DomainError("PURCHASE_REQUEST_NOT_PENDING", "Purchase request was already used");
      }
      if (locked.expiresAt.getTime() <= now.getTime()) {
        throw new DomainError("PURCHASE_REQUEST_EXPIRED", "This purchase request has expired");
      }

      // Serialise spend decisions for this customer.
      const account = await lockCreditAccount(tx, actor.id);
      if (!account) {
        throw new DomainError("CREDIT_ACCOUNT_NOT_ACTIVE", "Customer does not have a credit account");
      }
      const position = await assertSpendable(tx, actor.id, locked.amountKobo, now);

      // Vendor and settlement account are re-validated inside the same transaction.
      const { bank } = await assertVendorCanTransact(tx, locked.vendorId);

      const handoverDeadline = new Date(
        now.getTime() + config.handoverWindowHours * 60 * 60 * 1000,
      );

      const [created] = await tx
        .insert(transactions)
        .values({
          reference: newReference("TX"),
          purchaseRequestId: locked.id,
          customerId: locked.customerId,
          vendorId: locked.vendorId,
          vendorBankAccountId: bank.id,
          amountKobo: locked.amountKobo,
          status: "CREDIT_RESERVED",
          idempotencyKey: input.idempotencyKey,
          customerAuthorisedAt: now,
          handoverDeadline,
        })
        .returning();
      if (!created) throw new DomainError("INTERNAL", "Transaction could not be created");

      await tx.insert(creditReservations).values({
        creditAccountId: account.id,
        transactionId: created.id,
        amountKobo: created.amountKobo,
        status: "RESERVED",
        expiresAt: handoverDeadline,
      });

      await tx
        .update(purchaseRequests)
        .set({ status: "AUTHORISED", updatedAt: now })
        .where(eq(purchaseRequests.id, locked.id));

      await recordAudit(tx, {
        actorId: actor.id,
        actorRole: actor.roles.join(","),
        action: "purchase.authorised",
        resourceType: "transaction",
        resourceId: created.id,
        metadata: {
          purchaseRequestId: locked.id,
          vendorId: locked.vendorId,
          amountKobo: created.amountKobo,
          availableBeforeKobo: position.availableKobo,
          vendorBankAccountId: bank.id,
        },
        ip: context.ip,
        userAgent: context.userAgent,
      });

      return created;
    });

    const position = await getCreditPosition(db, actor.id, now);
    return {
      transaction,
      replayed: false,
      position: {
        availableKobo: position.availableKobo,
        outstandingKobo: position.outstandingKobo,
        approvedLimitKobo: position.approvedLimitKobo,
      },
    };
  } catch (error) {
    // A concurrent request with the same idempotency key may have won the race.
    const [raced] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.idempotencyKey, input.idempotencyKey))
      .limit(1);
    if (raced && raced.purchaseRequestId === request.id) {
      const position = await getCreditPosition(db, actor.id, now);
      return {
        transaction: raced,
        replayed: true,
        position: {
          availableKobo: position.availableKobo,
          outstandingKobo: position.outstandingKobo,
          approvedLimitKobo: position.approvedLimitKobo,
        },
      };
    }
    throw error;
  }
}

export async function getTransactionForCustomer(
  db: DbLike,
  customerId: string,
  transactionId: string,
) {
  const [row] = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, transactionId), eq(transactions.customerId, customerId)))
    .limit(1);
  if (!row) throw new DomainError("NOT_FOUND", "Transaction not found");
  return row;
}

export async function completeHandover(
  db: Database,
  transactionId: string,
  actor: AuthUser,
): Promise<typeof transactions.$inferSelect> {
  return db.transaction(async (tx) => {
    const [transaction] = await tx
      .select()
      .from(transactions)
      .where(eq(transactions.id, transactionId))
      .for("update");
    if (!transaction) throw new DomainError("NOT_FOUND", "Transaction not found");
    if (transaction.status !== "AWAITING_HANDOVER") {
      throw new DomainError("INVALID_TRANSITION", `Cannot complete from ${transaction.status}`);
    }

    const now = new Date();
    const [updated] = await tx
      .update(transactions)
      .set({ status: "COMPLETED", handoverConfirmedAt: now, completedAt: now, updatedAt: now })
      .where(eq(transactions.id, transactionId))
      .returning();
    if (!updated) throw new DomainError("INTERNAL", "Handover completion failed");

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: "transaction.handover_confirmed",
      resourceType: "transaction",
      resourceId: transactionId,
    });

    return updated;
  });
}

export async function listCustomerTransactions(db: DbLike, customerId: string, limit: number) {
  return db
    .select({
      id: transactions.id,
      reference: transactions.reference,
      amountKobo: transactions.amountKobo,
      status: transactions.status,
      vendorName: vendors.businessName,
      createdAt: transactions.createdAt,
      completedAt: transactions.completedAt,
    })
    .from(transactions)
    .innerJoin(vendors, eq(transactions.vendorId, vendors.id))
    .where(eq(transactions.customerId, customerId))
    .orderBy(desc(transactions.createdAt))
    .limit(limit);
}

export async function listVendorTransactions(db: DbLike, vendorId: string, limit: number) {
  return db
    .select({
      id: transactions.id,
      reference: transactions.reference,
      customerReference: users.reference,
      amountKobo: transactions.amountKobo,
      status: transactions.status,
      createdAt: transactions.createdAt,
    })
    .from(transactions)
    .innerJoin(users, eq(transactions.customerId, users.id))
    .where(eq(transactions.vendorId, vendorId))
    .orderBy(desc(transactions.createdAt))
    .limit(limit);
}

/** Expire stale requests. Intended to run on a Cloudflare Queue schedule. */
export async function expireStalePurchaseRequests(db: DbLike, now = new Date()): Promise<number> {
  const stale = await db
    .update(purchaseRequests)
    .set({ status: "EXPIRED", updatedAt: now })
    .where(and(eq(purchaseRequests.status, "AWAITING_CUSTOMER"), sql`${purchaseRequests.expiresAt} <= ${now}`))
    .returning({ id: purchaseRequests.id });
  return stale.length;
}

/** Guard used by tests and the vendor dashboard: no open requests while suspended. */
export async function openRequestsForVendor(db: DbLike, vendorId: string) {
  return db
    .select({ id: purchaseRequests.id, status: purchaseRequests.status })
    .from(purchaseRequests)
    .where(
      and(
        eq(purchaseRequests.vendorId, vendorId),
        inArray(purchaseRequests.status, ["AWAITING_CUSTOMER"]),
      ),
    );
}

export { vendorUsers };

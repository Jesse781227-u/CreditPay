import { and, desc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import type { DbLike } from "@creditpay/database";
import { creditAccounts, creditLimits, creditReservations } from "@creditpay/database";
import { DomainError, type CreditAccountStatus } from "@creditpay/shared";
import { accountBalance, customerReceivableCode } from "./ledger";

export interface CreditPosition {
  creditAccountId: string | null;
  status: CreditAccountStatus | null;
  approvedLimitKobo: number;
  reservedKobo: number;
  outstandingKobo: number;
  availableKobo: number;
}

export const EMPTY_POSITION: CreditPosition = {
  creditAccountId: null,
  status: null,
  approvedLimitKobo: 0,
  reservedKobo: 0,
  outstandingKobo: 0,
  availableKobo: 0,
};

/**
 * All five figures are derived from records, never from a stored mutable balance.
 * `available = limit - outstanding - reserved`, floored at zero.
 */
export async function getCreditPosition(
  db: DbLike,
  customerId: string,
  now: Date = new Date(),
): Promise<CreditPosition> {
  const [account] = await db
    .select()
    .from(creditAccounts)
    .where(eq(creditAccounts.userId, customerId))
    .limit(1);
  if (!account) return { ...EMPTY_POSITION };

  const [limit] = await db
    .select({ approvedLimitKobo: creditLimits.approvedLimitKobo })
    .from(creditLimits)
    .where(
      and(
        eq(creditLimits.creditAccountId, account.id),
        lte(creditLimits.effectiveFrom, now),
        or(isNull(creditLimits.effectiveUntil), gt(creditLimits.effectiveUntil, now)),
      ),
    )
    .orderBy(desc(creditLimits.effectiveFrom))
    .limit(1);

  const [reserved] = await db
    .select({ total: sql<string>`coalesce(sum(${creditReservations.amountKobo}), 0)::text` })
    .from(creditReservations)
    .where(
      and(
        eq(creditReservations.creditAccountId, account.id),
        // Deliberately status-based, not expiry-based: a reservation backing an
        // unresolved transfer must keep holding credit even if its nominal timer passed.
        eq(creditReservations.status, "RESERVED"),
      ),
    );

  const approvedLimitKobo = limit?.approvedLimitKobo ?? 0;
  const reservedKobo = Number(reserved?.total ?? 0);
  const outstandingKobo = Math.max(0, await accountBalance(db, customerReceivableCode(customerId)));
  const availableKobo = Math.max(0, approvedLimitKobo - outstandingKobo - reservedKobo);

  return {
    creditAccountId: account.id,
    status: account.status,
    approvedLimitKobo,
    reservedKobo,
    outstandingKobo,
    availableKobo,
  };
}

/**
 * Serialise every spend decision for a customer on this row. Concurrent authorisations
 * queue here, so two purchases cannot both read the same available balance.
 */
export async function lockCreditAccount(db: DbLike, customerId: string) {
  const [account] = await db
    .select()
    .from(creditAccounts)
    .where(eq(creditAccounts.userId, customerId))
    .for("update");
  return account ?? null;
}

export async function assertSpendable(
  db: DbLike,
  customerId: string,
  amountKobo: number,
  now: Date,
): Promise<CreditPosition> {
  const position = await getCreditPosition(db, customerId, now);
  if (!position.creditAccountId) {
    throw new DomainError("CREDIT_ACCOUNT_NOT_ACTIVE", "Customer does not have a credit account");
  }
  if (position.status !== "ACTIVE") {
    throw new DomainError("CREDIT_ACCOUNT_NOT_ACTIVE", "Customer credit account is not active", {
      status: position.status,
    });
  }
  if (position.availableKobo < amountKobo) {
    throw new DomainError("INSUFFICIENT_CREDIT", "Insufficient available credit", {
      availableKobo: position.availableKobo,
      requestedKobo: amountKobo,
    });
  }
  return position;
}

import { DomainError } from "./errors";

/* ------------------------------------------------------------------ *
 * Purchase requests (vendor-generated, customer-authorised)
 * ------------------------------------------------------------------ */

export const PURCHASE_REQUEST_STATUSES = [
  "AWAITING_CUSTOMER",
  "AUTHORISED",
  "DECLINED",
  "CANCELLED",
  "EXPIRED",
] as const;
export type PurchaseRequestStatus = (typeof PURCHASE_REQUEST_STATUSES)[number];

export const PURCHASE_REQUEST_TRANSITIONS: Record<
  PurchaseRequestStatus,
  readonly PurchaseRequestStatus[]
> = {
  AWAITING_CUSTOMER: ["AUTHORISED", "DECLINED", "CANCELLED", "EXPIRED"],
  AUTHORISED: [],
  DECLINED: [],
  CANCELLED: [],
  EXPIRED: [],
};

/* ------------------------------------------------------------------ *
 * Transactions (the money-moving record)
 * ------------------------------------------------------------------ */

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
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

/**
 * The only legal edges. Anything else is a bug, a replay or an attack and must be
 * rejected rather than coerced.
 */
export const TRANSACTION_TRANSITIONS: Record<TransactionStatus, readonly TransactionStatus[]> = {
  CREATED: ["AWAITING_CUSTOMER", "CANCELLED", "EXPIRED"],
  AWAITING_CUSTOMER: ["CUSTOMER_AUTHORISED", "CANCELLED", "EXPIRED"],
  CUSTOMER_AUTHORISED: ["CREDIT_RESERVED", "CANCELLED"],
  CREDIT_RESERVED: ["TRANSFER_PENDING", "TRANSFER_FAILED", "CANCELLED"],
  TRANSFER_PENDING: ["TRANSFER_CONFIRMED", "TRANSFER_FAILED"],
  // Money has moved. Handover is tracked separately from payment.
  TRANSFER_CONFIRMED: ["AWAITING_HANDOVER", "DISPUTED", "REFUNDED", "PARTIALLY_REFUNDED"],
  AWAITING_HANDOVER: ["COMPLETED", "DISPUTED"],
  COMPLETED: ["DISPUTED", "PARTIALLY_REFUNDED", "REFUNDED"],
  DISPUTED: ["COMPLETED", "PARTIALLY_REFUNDED", "REFUNDED"],
  PARTIALLY_REFUNDED: ["REFUNDED"],
  TRANSFER_FAILED: [],
  CANCELLED: [],
  EXPIRED: [],
  REFUNDED: [],
};

/** States in which customer credit is held. Used to decide whether to release it. */
export const CREDIT_HELD_STATES: readonly TransactionStatus[] = [
  "CUSTOMER_AUTHORISED",
  "CREDIT_RESERVED",
  "TRANSFER_PENDING",
  "TRANSFER_CONFIRMED",
  "AWAITING_HANDOVER",
  "COMPLETED",
  "DISPUTED",
  "PARTIALLY_REFUNDED",
];

export const TERMINAL_TRANSACTION_STATES: readonly TransactionStatus[] = [
  "COMPLETED",
  "TRANSFER_FAILED",
  "CANCELLED",
  "EXPIRED",
  "REFUNDED",
];

/* ------------------------------------------------------------------ *
 * Transfers
 * ------------------------------------------------------------------ */

export const TRANSFER_STATUSES = ["PENDING", "CONFIRMED", "FAILED", "REVERSED"] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

/**
 * A transfer is only "resolved" once it is CONFIRMED or FAILED. PENDING means we do not
 * know whether money moved, and a PENDING transfer must never be duplicated.
 */
export const UNRESOLVED_TRANSFER_STATUSES: readonly TransferStatus[] = ["PENDING"];

/* ------------------------------------------------------------------ *
 * Credit reservations
 * ------------------------------------------------------------------ */

export const RESERVATION_STATUSES = ["RESERVED", "CONSUMED", "RELEASED", "EXPIRED"] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

/* ------------------------------------------------------------------ *
 * Vendors / credit accounts
 * ------------------------------------------------------------------ */

export const VENDOR_STATUSES = [
  "PROSPECT",
  "AGREEMENT_PENDING",
  "VERIFICATION_PENDING",
  "APPROVED",
  "ACTIVE",
  "SUSPENDED",
  "TERMINATED",
] as const;
export type VendorStatus = (typeof VENDOR_STATUSES)[number];

export const VENDOR_ELIGIBLE_STATUSES: readonly VendorStatus[] = ["APPROVED", "ACTIVE"];

export const CREDIT_ACCOUNT_STATUSES = ["PENDING", "ACTIVE", "SUSPENDED", "CLOSED"] as const;
export type CreditAccountStatus = (typeof CREDIT_ACCOUNT_STATUSES)[number];

export const BANK_VERIFICATION_STATUSES = [
  "UNVERIFIED",
  "VERIFIED",
  "MISMATCH",
  "FAILED",
] as const;
export type BankVerificationStatus = (typeof BANK_VERIFICATION_STATUSES)[number];

export const BANK_APPROVAL_STATUSES = ["PENDING", "APPROVED", "REJECTED", "SUPERSEDED"] as const;
export type BankApprovalStatus = (typeof BANK_APPROVAL_STATUSES)[number];

/* ------------------------------------------------------------------ *
 * Guards
 * ------------------------------------------------------------------ */

export class InvalidTransitionError extends DomainError {
  constructor(from: string, to: string) {
    super("INVALID_TRANSITION", `Illegal transition from ${from} to ${to}`);
  }
}

export function canTransition(from: TransactionStatus, to: TransactionStatus): boolean {
  return TRANSACTION_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransactionTransition(from: TransactionStatus, to: TransactionStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

export function isVendorEligible(status: VendorStatus): boolean {
  return VENDOR_ELIGIBLE_STATUSES.includes(status);
}

/** A settlement account can only receive money while it is both verified and approved. */
export function isSettlementAccountUsable(account: {
  verificationStatus: BankVerificationStatus;
  approvalStatus: BankApprovalStatus;
  effectiveFrom: Date | null;
  effectiveUntil: Date | null;
  supersededAt: Date | null;
}): boolean {
  if (account.verificationStatus !== "VERIFIED") return false;
  if (account.approvalStatus !== "APPROVED") return false;
  if (account.supersededAt !== null) return false;
  const now = Date.now();
  if (account.effectiveFrom && account.effectiveFrom.getTime() > now) return false;
  if (account.effectiveUntil && account.effectiveUntil.getTime() <= now) return false;
  return true;
}

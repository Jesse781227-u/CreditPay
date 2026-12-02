export type ErrorCode =
  | "VALIDATION_FAILED"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "IDEMPOTENCY_MISMATCH"
  | "PURCHASE_REQUEST_EXPIRED"
  | "PURCHASE_REQUEST_NOT_PENDING"
  | "PURCHASE_ALREADY_AUTHORISED"
  | "AMOUNT_MISMATCH"
  | "INSUFFICIENT_CREDIT"
  | "CREDIT_ACCOUNT_NOT_ACTIVE"
  | "VENDOR_NOT_ELIGIBLE"
  | "VENDOR_BANK_ACCOUNT_NOT_VERIFIED"
  | "VENDOR_BANK_CHANGE_FORBIDDEN"
  | "TRANSFER_ALREADY_INITIATED"
  | "TRANSFER_NOT_CONFIRMED"
  | "INVALID_TRANSITION"
  | "CUSTOMER_SELF_AUTHORISATION_ONLY"
  | "VENDOR_CANNOT_AUTHORISE_PURCHASE"
  | "RATE_LIMITED"
  | "INTERNAL";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  IDEMPOTENCY_MISMATCH: 409,
  PURCHASE_REQUEST_EXPIRED: 409,
  PURCHASE_REQUEST_NOT_PENDING: 409,
  PURCHASE_ALREADY_AUTHORISED: 409,
  AMOUNT_MISMATCH: 409,
  INSUFFICIENT_CREDIT: 422,
  CREDIT_ACCOUNT_NOT_ACTIVE: 403,
  VENDOR_NOT_ELIGIBLE: 409,
  VENDOR_BANK_ACCOUNT_NOT_VERIFIED: 409,
  VENDOR_BANK_CHANGE_FORBIDDEN: 403,
  TRANSFER_ALREADY_INITIATED: 409,
  TRANSFER_NOT_CONFIRMED: 409,
  INVALID_TRANSITION: 409,
  CUSTOMER_SELF_AUTHORISATION_ONLY: 403,
  VENDOR_CANNOT_AUTHORISE_PURCHASE: 403,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }
}

export function notFound(resource: string): DomainError {
  return new DomainError("NOT_FOUND", `${resource} was not found`);
}

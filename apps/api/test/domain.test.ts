import { describe, expect, it } from "vitest";
import {
  BANK_APPROVAL_STATUSES,
  BANK_VERIFICATION_STATUSES,
  CREDIT_ACCOUNT_STATUSES,
  PURCHASE_REQUEST_STATUSES,
  RESERVATION_STATUSES,
  TRANSACTION_STATUSES,
  TRANSFER_STATUSES,
  VENDOR_STATUSES,
  assertTransactionTransition,
  canTransition,
  formatNaira,
  isSettlementAccountUsable,
  nairaToKobo,
} from "@creditpay/shared";
import * as schema from "@creditpay/database/schema";

/**
 * The SQL enums are declared separately from the domain constants so the migration tool
 * does not need to load application code. This test is the contract that keeps them equal.
 */
describe("schema and domain agree", () => {
  it("uses identical transaction, vendor, transfer and purchase enums", () => {
    expect([...schema.TRANSACTION_STATUSES]).toEqual([...TRANSACTION_STATUSES]);
    expect([...schema.VENDOR_STATUSES]).toEqual([...VENDOR_STATUSES]);
    expect([...schema.TRANSFER_STATUSES]).toEqual([...TRANSFER_STATUSES]);
    expect([...schema.PURCHASE_REQUEST_STATUSES]).toEqual([...PURCHASE_REQUEST_STATUSES]);
    expect([...schema.RESERVATION_STATUSES]).toEqual([...RESERVATION_STATUSES]);
    expect([...schema.CREDIT_ACCOUNT_STATUSES]).toEqual([...CREDIT_ACCOUNT_STATUSES]);
    expect([...schema.BANK_VERIFICATION_STATUSES]).toEqual([...BANK_VERIFICATION_STATUSES]);
    expect([...schema.BANK_APPROVAL_STATUSES]).toEqual([...BANK_APPROVAL_STATUSES]);
  });
});

describe("money handling", () => {
  it("parses naira strings into integer kobo without floating point", () => {
    expect(nairaToKobo("1,000.50")).toBe(100_050);
    expect(nairaToKobo("0.99")).toBe(99);
    expect(nairaToKobo("1250")).toBe(125_000);
    expect(formatNaira(10_000_000)).toBe("₦100,000.00");
  });

  it("rejects malformed or over-precise amounts", () => {
    expect(() => nairaToKobo("10.999")).toThrow();
    expect(() => nairaToKobo("-5")).toThrow();
    expect(() => nairaToKobo("abc")).toThrow();
  });
});

describe("transaction state machine", () => {
  it("allows the documented purchase path", () => {
    expect(canTransition("CREDIT_RESERVED", "TRANSFER_PENDING")).toBe(true);
    expect(canTransition("TRANSFER_PENDING", "TRANSFER_CONFIRMED")).toBe(true);
    expect(canTransition("TRANSFER_CONFIRMED", "AWAITING_HANDOVER")).toBe(true);
    expect(canTransition("AWAITING_HANDOVER", "COMPLETED")).toBe(true);
  });

  it("refuses to complete a purchase before money has moved", () => {
    expect(canTransition("CREDIT_RESERVED", "COMPLETED")).toBe(false);
    expect(() => assertTransactionTransition("CREDIT_RESERVED", "COMPLETED")).toThrow(
      /Illegal transition/,
    );
  });

  it("never allows a refunded or failed transaction to be replayed", () => {
    expect(canTransition("TRANSFER_FAILED", "TRANSFER_PENDING")).toBe(false);
    expect(canTransition("REFUNDED", "COMPLETED")).toBe(false);
  });
});

describe("settlement account usability", () => {
  const base = {
    verificationStatus: "VERIFIED" as const,
    approvalStatus: "APPROVED" as const,
    effectiveFrom: new Date(Date.now() - 1000),
    effectiveUntil: null,
    supersededAt: null,
  };

  it("accepts a verified, approved, current account", () => {
    expect(isSettlementAccountUsable(base)).toBe(true);
  });

  it("rejects an unverified or superseded account", () => {
    expect(isSettlementAccountUsable({ ...base, verificationStatus: "MISMATCH" })).toBe(false);
    expect(isSettlementAccountUsable({ ...base, approvalStatus: "PENDING" })).toBe(false);
    expect(isSettlementAccountUsable({ ...base, supersededAt: new Date() })).toBe(false);
    expect(isSettlementAccountUsable({ ...base, effectiveUntil: new Date(Date.now() - 1) })).toBe(
      false,
    );
  });
});

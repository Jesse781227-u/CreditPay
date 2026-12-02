import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  creditReservations,
  ledgerEntries,
  transactions,
  vendorTransfers,
} from "@creditpay/database";
import { DomainError } from "@creditpay/shared";
import {
  createTestContext,
  grantCredit,
  seedActiveVendor,
  seedUser,
  TEST_CONFIG,
  TEST_WEBHOOK_SECRET,
  type SeededUser,
  type SeededVendor,
  type TestContext,
} from "./harness";
import { authorisePurchase, createPurchaseRequest } from "../src/services/purchases";
import { initiateTransfer } from "../src/services/transfers";
import { getCreditPosition } from "../src/services/credit";
import { ledgerTotals } from "../src/services/ledger";
import { setVendorStatus } from "../src/services/vendors";
import { hmacSha256Hex } from "../src/lib/crypto";

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  try {
    await promise;
  } catch (error) {
    expect((error as DomainError).code).toBe(code);
    return;
  }
  throw new Error(`Expected DomainError ${code}`);
}

async function pendingPurchase(
  ctx: TestContext,
  customer: SeededUser,
  vendor: SeededVendor,
  amountKobo: number,
  key: string,
) {
  const request = await createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
    customerReference: customer.reference,
    amountKobo,
    description: "Groceries",
  });
  const authorised = await authorisePurchase(ctx.db, TEST_CONFIG, customer.auth, {
    qrToken: request.qrToken,
    amountKobo,
    idempotencyKey: key,
  });
  return { transaction: authorised.transaction, qrToken: request.qrToken };
}

async function sendWebhook(
  ctx: TestContext,
  event: { id: string; reference: string; status: string; amountKobo?: number },
  secret = TEST_WEBHOOK_SECRET,
) {
  const body = JSON.stringify(event);
  const signature = await hmacSha256Hex(secret, body);
  return ctx.app.request("/api/v1/webhooks/transfers/mock", {
    method: "POST",
    headers: { "content-type": "application/json", "x-mock-signature": signature },
    body,
  });
}

describe("vendor payouts", () => {
  let ctx: TestContext;
  let customer: SeededUser;
  let vendor: SeededVendor;

  beforeEach(async () => {
    ctx = await createTestContext();
    customer = await seedUser(ctx, { roles: ["customer"] });
    await grantCredit(ctx, customer.id, 100_000_00);
    vendor = await seedActiveVendor(ctx);
  });

  afterEach(async () => {
    await ctx.close();
  });

  it("keeps the transfer pending and posts nothing until the provider confirms", async () => {
    const { transaction } = await pendingPurchase(ctx, customer, vendor, 20_000_00, "trf-pending");

    const transfer = await initiateTransfer(ctx.db, ctx.deps, transaction.id, null);

    expect(transfer.status).toBe("PENDING");
    const [row] = await ctx.db.select().from(transactions).where(eq(transactions.id, transaction.id));
    expect(row?.status).toBe("TRANSFER_PENDING");
    expect(await ctx.db.select().from(ledgerEntries)).toHaveLength(0);

    const position = await getCreditPosition(ctx.db, customer.id);
    expect(position.reservedKobo).toBe(20_000_00);
    expect(position.availableKobo).toBe(80_000_00);
  });

  it("releases the reservation when the provider rejects the transfer", async () => {
    const { transaction } = await pendingPurchase(ctx, customer, vendor, 20_000_00, "trf-fail");
    ctx.payments.queueResult({
      status: "FAILED",
      providerReference: "mock_failed_1",
      failureReason: "Beneficiary bank unavailable",
    });

    const transfer = await initiateTransfer(ctx.db, ctx.deps, transaction.id, null);
    expect(transfer.status).toBe("FAILED");

    const [row] = await ctx.db.select().from(transactions).where(eq(transactions.id, transaction.id));
    expect(row?.status).toBe("TRANSFER_FAILED");

    const [reservation] = await ctx.db.select().from(creditReservations);
    expect(reservation?.status).toBe("RELEASED");

    const position = await getCreditPosition(ctx.db, customer.id);
    expect(position.reservedKobo).toBe(0);
    expect(position.availableKobo).toBe(100_000_00);
    expect(await ctx.db.select().from(ledgerEntries)).toHaveLength(0);
  });

  it("confirms a pending transfer from a signed webhook and posts a balanced ledger", async () => {
    const { transaction } = await pendingPurchase(ctx, customer, vendor, 30_000_00, "trf-confirm");
    const transfer = await initiateTransfer(ctx.db, ctx.deps, transaction.id, null);
    expect(transfer.providerReference).toBeTruthy();

    const response = await sendWebhook(ctx, {
      id: "evt_confirm_1",
      reference: transfer.providerReference as string,
      status: "SUCCESS",
      amountKobo: 30_000_00,
    });
    expect(response.status).toBe(200);

    const [txn] = await ctx.db.select().from(transactions).where(eq(transactions.id, transaction.id));
    expect(txn?.status).toBe("AWAITING_HANDOVER");

    const [confirmed] = await ctx.db
      .select()
      .from(vendorTransfers)
      .where(eq(vendorTransfers.id, transfer.id));
    expect(confirmed?.status).toBe("CONFIRMED");

    const [reservation] = await ctx.db.select().from(creditReservations);
    expect(reservation?.status).toBe("CONSUMED");

    const totals = await ledgerTotals(ctx.db);
    expect(totals.difference).toBe(0);
    expect(totals.debitKobo).toBe(60_000_00);

    const position = await getCreditPosition(ctx.db, customer.id);
    expect(position.outstandingKobo).toBe(30_000_00);
    expect(position.availableKobo).toBe(70_000_00);
    expect(position.reservedKobo).toBe(0);
  });

  it("processes a duplicate webhook exactly once", async () => {
    const { transaction } = await pendingPurchase(ctx, customer, vendor, 12_000_00, "trf-dup");
    const transfer = await initiateTransfer(ctx.db, ctx.deps, transaction.id, null);

    const event = {
      id: "evt_duplicate_1",
      reference: transfer.providerReference as string,
      status: "SUCCESS" as const,
      amountKobo: 12_000_00,
    };
    const first = await sendWebhook(ctx, event);
    const firstBody = (await first.json()) as { data: { duplicate: boolean; handled: boolean } };
    expect(firstBody.data.duplicate).toBe(false);
    expect(firstBody.data.handled).toBe(true);

    const second = await sendWebhook(ctx, event);
    const secondBody = (await second.json()) as { data: { duplicate: boolean } };
    expect(secondBody.data.duplicate).toBe(true);

    expect(await ctx.db.select().from(ledgerEntries)).toHaveLength(4);
    const [row] = await ctx.db.select().from(transactions).where(eq(transactions.id, transaction.id));
    expect(row?.status).toBe("AWAITING_HANDOVER");
  });

  it("never initiates a second transfer for the same transaction", async () => {
    const { transaction } = await pendingPurchase(ctx, customer, vendor, 8_000_00, "trf-once");
    const first = await initiateTransfer(ctx.db, ctx.deps, transaction.id, null);
    const second = await initiateTransfer(ctx.db, ctx.deps, transaction.id, null);

    expect(second.id).toBe(first.id);
    expect(ctx.payments.calls).toHaveLength(1);
    expect(await ctx.db.select().from(vendorTransfers)).toHaveLength(1);
  });

  it("blocks the payout if the vendor is suspended after authorisation", async () => {
    const { transaction } = await pendingPurchase(ctx, customer, vendor, 9_000_00, "trf-suspend");
    await setVendorStatus(ctx.db, vendor.vendorId, "SUSPENDED", {
      ...vendor.owner.auth,
      roles: ["super_admin"],
    });

    await expectCode(initiateTransfer(ctx.db, ctx.deps, transaction.id, null), "VENDOR_NOT_ELIGIBLE");

    const [row] = await ctx.db.select().from(transactions).where(eq(transactions.id, transaction.id));
    expect(row?.status).toBe("CREDIT_RESERVED");
    expect(await ctx.db.select().from(vendorTransfers)).toHaveLength(0);
  });

  it("refuses a webhook with an invalid signature", async () => {
    const { transaction } = await pendingPurchase(ctx, customer, vendor, 7_000_00, "trf-badsig");
    const transfer = await initiateTransfer(ctx.db, ctx.deps, transaction.id, null);

    const body = JSON.stringify({
      id: "evt_bad_sig",
      reference: transfer.providerReference,
      status: "SUCCESS",
    });
    const response = await ctx.app.request("/api/v1/webhooks/transfers/mock", {
      method: "POST",
      headers: { "content-type": "application/json", "x-mock-signature": "deadbeef" },
      body,
    });
    expect(response.status).toBe(401);

    const [row] = await ctx.db.select().from(transactions).where(eq(transactions.id, transaction.id));
    expect(row?.status).toBe("TRANSFER_PENDING");
  });

  it("does not move money on a webhook whose amount does not match", async () => {
    const { transaction } = await pendingPurchase(ctx, customer, vendor, 11_000_00, "trf-amount");
    const transfer = await initiateTransfer(ctx.db, ctx.deps, transaction.id, null);

    const response = await sendWebhook(ctx, {
      id: "evt_amount_mismatch",
      reference: transfer.providerReference as string,
      status: "SUCCESS",
      amountKobo: 1_000,
    });
    expect(response.status).toBe(409);

    const [row] = await ctx.db.select().from(transactions).where(eq(transactions.id, transaction.id));
    expect(row?.status).toBe("TRANSFER_PENDING");
    expect(await ctx.db.select().from(ledgerEntries)).toHaveLength(0);
  });
});

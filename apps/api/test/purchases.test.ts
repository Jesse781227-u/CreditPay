import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { creditReservations, purchaseRequests, transactions } from "@creditpay/database";
import { DomainError } from "@creditpay/shared";
import {
  createTestContext,
  grantCredit,
  seedActiveVendor,
  seedUser,
  TEST_CONFIG,
  TEST_PASSWORD,
  type SeededUser,
  type TestContext,
} from "./harness";
import { authorisePurchase, createPurchaseRequest } from "../src/services/purchases";
import { getCreditPosition } from "../src/services/credit";
import { setVendorStatus } from "../src/services/vendors";

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe(code);
    return;
  }
  throw new Error(`Expected DomainError ${code}, but the call succeeded`);
}

describe("physical purchase authorisation", () => {
  let ctx: TestContext;
  let customer: SeededUser;

  beforeEach(async () => {
    ctx = await createTestContext();
    customer = await seedUser(ctx, { roles: ["customer"] });
    await grantCredit(ctx, customer.id, 100_000_00); // ₦100,000
  });

  afterEach(async () => {
    await ctx.close();
  });

  it("rejects an expired purchase request and marks it EXPIRED", async () => {
    const vendor = await seedActiveVendor(ctx);
    const created = await createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
      customerReference: customer.reference,
      amountKobo: 15_000_00,
      description: "Groceries",
    });

    await ctx.db
      .update(purchaseRequests)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(purchaseRequests.id, created.request.id));

    await expectCode(
      authorisePurchase(ctx.db, TEST_CONFIG, customer.auth, {
        qrToken: created.qrToken,
        amountKobo: 15_000_00,
        idempotencyKey: "idem-expired",
      }),
      "PURCHASE_REQUEST_EXPIRED",
    );

    const [row] = await ctx.db
      .select()
      .from(purchaseRequests)
      .where(eq(purchaseRequests.id, created.request.id));
    expect(row?.status).toBe("EXPIRED");
  });

  it("rejects a purchase above available credit and reserves nothing", async () => {
    const vendor = await seedActiveVendor(ctx);
    const created = await createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
      customerReference: customer.reference,
      amountKobo: 120_000_00,
      description: "Bulk household items",
    });

    await expectCode(
      authorisePurchase(ctx.db, TEST_CONFIG, customer.auth, {
        qrToken: created.qrToken,
        amountKobo: 120_000_00,
        idempotencyKey: "idem-insufficient",
      }),
      "INSUFFICIENT_CREDIT",
    );

    const position = await getCreditPosition(ctx.db, customer.id);
    expect(position.reservedKobo).toBe(0);
    expect(position.availableKobo).toBe(100_000_00);
    const rows = await ctx.db.select().from(transactions);
    expect(rows).toHaveLength(0);
  });

  it("blocks purchase requests from a suspended vendor", async () => {
    const vendor = await seedActiveVendor(ctx);
    await setVendorStatus(ctx.db, vendor.vendorId, "SUSPENDED", {
      ...vendor.owner.auth,
      roles: ["super_admin"],
    });

    await expectCode(
      createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
        customerReference: customer.reference,
        amountKobo: 10_000_00,
        description: "Groceries",
      }),
      "VENDOR_NOT_ELIGIBLE",
    );
  });

  it("blocks payouts when the vendor has no approved settlement account", async () => {
    const vendor = await seedActiveVendor(ctx);
    // Simulate an operational failure that leaves the vendor active without a usable bank
    // account: the transaction layer must still refuse to transact.
    const { vendorBankAccounts } = await import("@creditpay/database");
    await ctx.db
      .update(vendorBankAccounts)
      .set({ approvalStatus: "PENDING", supersededAt: new Date() })
      .where(eq(vendorBankAccounts.id, vendor.bankAccountId));

    await expectCode(
      createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
        customerReference: customer.reference,
        amountKobo: 10_000_00,
        description: "Groceries",
      }),
      "VENDOR_BANK_ACCOUNT_NOT_VERIFIED",
    );
  });

  it("rejects authorisation by a different customer", async () => {
    const vendor = await seedActiveVendor(ctx);
    const stranger = await seedUser(ctx, { roles: ["customer"] });
    await grantCredit(ctx, stranger.id, 100_000_00);

    const created = await createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
      customerReference: customer.reference,
      amountKobo: 10_000_00,
      description: "Groceries",
    });

    await expectCode(
      authorisePurchase(ctx.db, TEST_CONFIG, stranger.auth, {
        qrToken: created.qrToken,
        amountKobo: 10_000_00,
        idempotencyKey: "idem-stranger",
      }),
      "CUSTOMER_SELF_AUTHORISATION_ONLY",
    );
  });

  it("refuses an amount that differs from the amount the vendor requested", async () => {
    const vendor = await seedActiveVendor(ctx);
    const created = await createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
      customerReference: customer.reference,
      amountKobo: 10_000_00,
      description: "Groceries",
    });

    await expectCode(
      authorisePurchase(ctx.db, TEST_CONFIG, customer.auth, {
        qrToken: created.qrToken,
        amountKobo: 9_000_00,
        idempotencyKey: "idem-mismatch",
      }),
      "AMOUNT_MISMATCH",
    );
  });

  it("is idempotent: the same authorisation key never creates a second transaction", async () => {
    const vendor = await seedActiveVendor(ctx);
    const created = await createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
      customerReference: customer.reference,
      amountKobo: 10_000_00,
      description: "Groceries",
    });

    const first = await authorisePurchase(ctx.db, TEST_CONFIG, customer.auth, {
      qrToken: created.qrToken,
      amountKobo: 10_000_00,
      idempotencyKey: "idem-replay",
    });
    const second = await authorisePurchase(ctx.db, TEST_CONFIG, customer.auth, {
      qrToken: created.qrToken,
      amountKobo: 10_000_00,
      idempotencyKey: "idem-replay",
    });

    expect(second.replayed).toBe(true);
    expect(second.transaction.id).toBe(first.transaction.id);
    expect(await ctx.db.select().from(transactions)).toHaveLength(1);

    const position = await getCreditPosition(ctx.db, customer.id);
    expect(position.reservedKobo).toBe(10_000_00);
    expect(position.availableKobo).toBe(90_000_00);
  });

  it("never lets two sequential purchases exceed the limit", async () => {
    const vendor = await seedActiveVendor(ctx);
    const requestA = await createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
      customerReference: customer.reference,
      amountKobo: 60_000_00,
      description: "First basket",
    });
    const requestB = await createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
      customerReference: customer.reference,
      amountKobo: 60_000_00,
      description: "Second basket",
    });

    await authorisePurchase(ctx.db, TEST_CONFIG, customer.auth, {
      qrToken: requestA.qrToken,
      amountKobo: 60_000_00,
      idempotencyKey: "idem-a",
    });

    await expectCode(
      authorisePurchase(ctx.db, TEST_CONFIG, customer.auth, {
        qrToken: requestB.qrToken,
        amountKobo: 60_000_00,
        idempotencyKey: "idem-b",
      }),
      "INSUFFICIENT_CREDIT",
    );

    const position = await getCreditPosition(ctx.db, customer.id);
    expect(position.reservedKobo).toBe(60_000_00);
    expect(position.availableKobo).toBe(40_000_00);
  });

  it("keeps the reservation tied to exactly one transaction", async () => {
    const vendor = await seedActiveVendor(ctx);
    const created = await createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
      customerReference: customer.reference,
      amountKobo: 25_000_00,
      description: "Pharmacy items",
    });
    const result = await authorisePurchase(ctx.db, TEST_CONFIG, customer.auth, {
      qrToken: created.qrToken,
      amountKobo: 25_000_00,
      idempotencyKey: "idem-reservation",
    });

    const reservations = await ctx.db.select().from(creditReservations);
    expect(reservations).toHaveLength(1);
    expect(reservations[0]?.transactionId).toBe(result.transaction.id);
    expect(reservations[0]?.status).toBe("RESERVED");
  });
});

describe("purchase authorisation over HTTP", () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestContext();
  });

  afterEach(async () => {
    await ctx.close();
  });

  it("requires the customer's own session to authorise a scanned request", async () => {
    const customer = await seedUser(ctx, { roles: ["customer"] });
    await grantCredit(ctx, customer.id, 50_000_00);
    const vendor = await seedActiveVendor(ctx);

    const created = await createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
      customerReference: customer.reference,
      amountKobo: 5_000_00,
      description: "Essentials",
    });

    const anonymous = await ctx.app.request("/api/v1/purchases/authorise", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        qrToken: created.qrToken,
        amountKobo: 5_000_00,
        idempotencyKey: "http-anon",
      }),
    });
    expect(anonymous.status).toBe(401);

    const login = await ctx.app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: customer.email, password: TEST_PASSWORD }),
    });
    const { data } = (await login.json()) as { data: { token: string } };

    const authorised = await ctx.app.request("/api/v1/purchases/authorise", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${data.token}` },
      body: JSON.stringify({
        qrToken: created.qrToken,
        amountKobo: 5_000_00,
        idempotencyKey: "http-customer",
      }),
    });
    expect(authorised.status).toBe(201);
    const body = (await authorised.json()) as {
      data: { transaction: { status: string }; transfer: { status: string } };
    };
    expect(body.data.transaction.status).toBe("TRANSFER_PENDING");
    expect(body.data.transfer.status).toBe("PENDING");
  });
});

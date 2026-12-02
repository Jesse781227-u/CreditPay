import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DomainError, hasPermission } from "@creditpay/shared";
import {
  authHeaders,
  createTestContext,
  grantCredit,
  login,
  seedActiveVendor,
  seedUser,
  TEST_CONFIG,
  TEST_INTERNAL_SECRET,
  vendorInput,
  type TestContext,
} from "./harness";
import {
  approveBankAccount,
  createVendor,
  getVendorById,
  proposeBankAccountChange,
  verifyBankAccount,
  verifyBusiness,
} from "../src/services/vendors";
import { authorisePurchase, createPurchaseRequest } from "../src/services/purchases";

describe("vendor settlement account is a security boundary", () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestContext();
  });

  afterEach(async () => {
    await ctx.close();
  });

  it("requires a second administrator to approve a settlement account", async () => {
    const creator = await seedUser(ctx, { roles: ["super_admin"] });
    const verifier = await seedUser(ctx, { roles: ["operations_admin"] });

    const created = await createVendor(ctx.db, ctx.deps, vendorInput(), creator.auth);
    await verifyBusiness(ctx.db, created.vendor.id, creator.auth);
    const account = await verifyBankAccount(ctx.db, ctx.deps, created.vendor.id, verifier.auth);

    await expect(
      approveBankAccount(
        ctx.db,
        created.vendor.id,
        account.id,
        verifier.auth,
        "APPROVED",
        "Self approval attempt",
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const approver = await seedUser(ctx, { roles: ["super_admin"] });
    const approved = await approveBankAccount(
      ctx.db,
      created.vendor.id,
      account.id,
      approver.auth,
      "APPROVED",
      "Independent review",
    );
    expect(approved.approvalStatus).toBe("APPROVED");
    expect(approved.usable).toBe(true);
  });

  it("keeps a superseded account in history instead of overwriting it", async () => {
    const vendor = await seedActiveVendor(ctx);
    const admin = await seedUser(ctx, { roles: ["super_admin"] });
    const proposal = await proposeBankAccountChange(
      ctx.db,
      ctx.deps,
      vendor.vendorId,
      {
        bankCode: "044",
        bankName: "Access Bank",
        accountNumber: "9876543210",
        accountName: "ADEOLA SUPERMARKET LIMITED",
        reason: "Business switched settlement bank",
      },
      admin.auth,
    );

    // The proposal alone must not move the live settlement account.
    const before = await getVendorById(ctx.db, vendor.vendorId);
    expect(before.bankAccount?.id).toBe(vendor.bankAccountId);

    const verifier = await seedUser(ctx, { roles: ["operations_admin"] });
    // The mock resolves a different account name for this number, so verification must be
    // a mismatch and approval must be refused.
    const verified = await verifyBankAccount(ctx.db, ctx.deps, vendor.vendorId, verifier.auth, proposal.id);
    expect(verified.verificationStatus).toBe("MISMATCH");

    const approver = await seedUser(ctx, { roles: ["super_admin"] });
    await expect(
      approveBankAccount(ctx.db, vendor.vendorId, proposal.id, approver.auth, "APPROVED", "Should fail"),
    ).rejects.toMatchObject({ code: "VENDOR_BANK_ACCOUNT_NOT_VERIFIED" });

    const after = await getVendorById(ctx.db, vendor.vendorId);
    expect(after.bankAccount?.id).toBe(vendor.bankAccountId);
  });

  it("has no vendor-facing route to change settlement details", async () => {
    const vendor = await seedActiveVendor(ctx);
    const token = await login(ctx, vendor.owner.email);

    const response = await ctx.app.request("/api/v1/vendor/profile", {
      method: "PATCH",
      headers: { ...authHeaders(token), "content-type": "application/json" },
      body: JSON.stringify({ bankCode: "044", accountNumber: "9876543210" }),
    });
    expect(response.status).toBe(404);
  });

  it("does not expose bank details on the public store page", async () => {
    const vendor = await seedActiveVendor(ctx);
    const response = await ctx.app.request(`/api/v1/vendors/${vendor.vendorId}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: Record<string, unknown> };
    expect(body.data).not.toHaveProperty("bankAccount");
    expect(body.data).toMatchObject({ status: "ACTIVE" });
  });
});

describe("role-based access control", () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestContext();
  });

  afterEach(async () => {
    await ctx.close();
  });

  it("keeps vendor creation restricted to a super administrator", async () => {
    expect(hasPermission(["operations_admin"], "vendor.create")).toBe(false);
    expect(hasPermission(["super_admin"], "vendor.create")).toBe(true);

    const operator = await seedUser(ctx, { roles: ["operations_admin"] });
    const token = await login(ctx, operator.email);
    const response = await ctx.app.request("/api/v1/admin/vendors", {
      method: "POST",
      headers: { ...authHeaders(token), "content-type": "application/json" },
      body: JSON.stringify(vendorInput()),
    });
    expect(response.status).toBe(403);
  });

  it("refuses a vendor session access to admin endpoints", async () => {
    const vendor = await seedActiveVendor(ctx);
    const token = await login(ctx, vendor.owner.email);
    const response = await ctx.app.request("/api/v1/admin/transfers", {
      headers: authHeaders(token),
    });
    expect(response.status).toBe(403);
  });

  it("does not let a vendor authorise a purchase on the customer's behalf", async () => {
    const vendor = await seedActiveVendor(ctx);
    const customer = await seedUser(ctx, { roles: ["customer"] });
    await grantCredit(ctx, customer.id, 50_000_00);

    const token = await login(ctx, vendor.owner.email);
    const response = await ctx.app.request("/api/v1/purchases/authorise", {
      method: "POST",
      headers: { ...authHeaders(token), "content-type": "application/json" },
      body: JSON.stringify({ reference: "PR-2026-XXXX", amountKobo: 1000, idempotencyKey: "vendor-try" }),
    });
    expect(response.status).toBe(403);
  });

  it("protects the internal payout endpoint with a service secret", async () => {
    const vendor = await seedActiveVendor(ctx);
    const customer = await seedUser(ctx, { roles: ["customer"] });
    await grantCredit(ctx, customer.id, 50_000_00);
    const request = await createPurchaseRequest(ctx.db, TEST_CONFIG, vendor.owner.auth, {
      customerReference: customer.reference,
      amountKobo: 5_000_00,
      description: "Groceries",
    });
    const authorised = await authorisePurchase(ctx.db, TEST_CONFIG, customer.auth, {
      qrToken: request.qrToken,
      amountKobo: 5_000_00,
      idempotencyKey: "internal-test",
    });

    const denied = await ctx.app.request("/api/v1/internal/transfers/vendor", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ transactionId: authorised.transaction.id }),
    });
    expect(denied.status).toBe(401);

    const allowed = await ctx.app.request("/api/v1/internal/transfers/vendor", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-internal-secret": TEST_INTERNAL_SECRET,
      },
      body: JSON.stringify({ transactionId: authorised.transaction.id }),
    });
    expect(allowed.status).toBe(200);
    const body = (await allowed.json()) as { data: { status: string } };
    expect(body.data.status).toBe("PENDING");
  });

  it("rejects settlement-account approval from an administrator who just verified it", async () => {
    const creator = await seedUser(ctx, { roles: ["super_admin"] });
    const verifier = await seedUser(ctx, { roles: ["operations_admin"] });
    const created = await createVendor(ctx.db, ctx.deps, vendorInput(), creator.auth);
    await verifyBusiness(ctx.db, created.vendor.id, creator.auth);
    const account = await verifyBankAccount(ctx.db, ctx.deps, created.vendor.id, verifier.auth);

    let error: unknown;
    try {
      await approveBankAccount(ctx.db, created.vendor.id, account.id, verifier.auth, "APPROVED", "x");
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).status).toBe(403);
  });
});

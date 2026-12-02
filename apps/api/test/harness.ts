import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { Database } from "@creditpay/database";
import * as schema from "@creditpay/database/schema";
import {
  creditAccounts,
  creditLimits,
  userProfiles,
  users,
} from "@creditpay/database";
import {
  newReference,
  type CreateVendorInput,
  type Role,
} from "@creditpay/shared";
import type { AppConfig, AppDependencies, AuthUser } from "../src/config";
import { hashPassword } from "../src/lib/crypto";
import { MockIdentityProvider } from "../src/integrations/identity/mock";
import { MockSmsProvider } from "../src/integrations/sms/mock";
import { MockPaymentProvider } from "../src/integrations/payments/mock";
import type { PaymentProvider } from "../src/integrations/payments/provider";
import { buildApp } from "../src/app";
import {
  approveBankAccount,
  assignRole,
  createVendor,
  setVendorStatus,
  verifyBankAccount,
  verifyBusiness,
} from "../src/services/vendors";

const MIGRATIONS = new URL("../../../packages/database/migrations/", import.meta.url);

export const TEST_PASSWORD = "Password123!";
/** 32 zero bytes, base64. Test-only key. */
const TEST_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
export const TEST_WEBHOOK_SECRET = "test-webhook-secret";
export const TEST_INTERNAL_SECRET = "test-internal-secret";

export const TEST_CONFIG: AppConfig = {
  environment: "local",
  sessionTtlHours: 12,
  purchaseRequestTtlSeconds: 600,
  handoverWindowHours: 24,
  maxPurchaseAmountKobo: 50_000_000,
  bankEncryptionKey: TEST_ENCRYPTION_KEY,
  internalServiceSecret: TEST_INTERNAL_SECRET,
  transferWebhookSecret: TEST_WEBHOOK_SECRET,
  repaymentWebhookSecret: "test-repayment-secret",
};

export interface TestContext {
  client: PGlite;
  db: Database;
  deps: AppDependencies;
  payments: MockPaymentProvider;
  identity: MockIdentityProvider;
  sms: MockSmsProvider;
  app: ReturnType<typeof buildApp>;
  close: () => Promise<void>;
}

export async function createTestContext(
  options: { payments?: PaymentProvider; identity?: MockIdentityProvider } = {},
): Promise<TestContext> {
  const client = new PGlite();
  await client.waitReady;
  for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith(".sql")).sort()) {
    await client.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
  }

  const db = drizzle(client, { schema }) as unknown as Database;
  const payments = (options.payments as MockPaymentProvider) ?? new MockPaymentProvider(TEST_WEBHOOK_SECRET);
  const identity =
    options.identity ??
    new MockIdentityProvider({ "0123456789": "ADEOLA SUPERMARKET LIMITED" });
  const sms = new MockSmsProvider();
  const deps: AppDependencies = { db, config: TEST_CONFIG, payments, identity, sms };
  const app = buildApp(deps);

  return {
    client,
    db,
    deps,
    payments,
    identity,
    sms,
    app,
    close: async () => {
      await client.close();
    },
  };
}

export interface SeededUser {
  id: string;
  reference: string;
  email: string;
  phone: string;
  auth: AuthUser;
}

let phoneCounter = 0;

export async function seedUser(
  ctx: TestContext,
  options: { roles: Role[]; status?: string; email?: string },
): Promise<SeededUser> {
  phoneCounter += 1;
  const suffix = String(phoneCounter).padStart(7, "0");
  const email = options.email ?? `user${suffix}@example.ng`;
  const phone = `+234803${suffix}`;
  const [user] = await ctx.db
    .insert(users)
    .values({
      reference: newReference("CUS"),
      email,
      phone,
      passwordHash: await hashPassword(TEST_PASSWORD),
      status: (options.status ?? "ACTIVE") as
        | "PENDING_VERIFICATION"
        | "ACTIVE"
        | "SUSPENDED"
        | "CLOSED",
    })
    .returning();
  if (!user) throw new Error("seed user failed");

  await ctx.db.insert(userProfiles).values({
    userId: user.id,
    firstName: "Test",
    lastName: "User",
  });

  for (const role of options.roles) await assignRole(ctx.db, user.id, role);

  return {
    id: user.id,
    reference: user.reference,
    email,
    phone,
    auth: {
      id: user.id,
      reference: user.reference,
      roles: options.roles,
      email,
      phone,
      status: options.status ?? "ACTIVE",
      vendorId: null,
    },
  };
}

export async function grantCredit(
  ctx: TestContext,
  userId: string,
  approvedLimitKobo: number,
): Promise<string> {
  const [account] = await ctx.db
    .insert(creditAccounts)
    .values({ userId, status: "ACTIVE" })
    .returning();
  if (!account) throw new Error("credit account seed failed");
  await ctx.db.insert(creditLimits).values({
    creditAccountId: account.id,
    approvedLimitKobo,
    effectiveFrom: new Date(Date.now() - 60 * 60 * 1000),
    decisionReference: "seed-decision",
  });
  return account.id;
}

export interface SeededVendor {
  vendorId: string;
  bankAccountId: string;
  owner: SeededUser;
}

export function vendorInput(overrides: Partial<CreateVendorInput> = {}): CreateVendorInput {
  return {
    businessName: "Adeola Supermarket",
    businessCategory: "groceries",
    description: "Neighbourhood grocery store selling staples and household essentials.",
    contactPerson: "Adeola Bello",
    contactPhone: "+2348021112222",
    contactEmail: "store@adeola.example.ng",
    address: "12 Allen Avenue, Ikeja, Lagos",
    location: { latitude: 6.6018, longitude: 3.3515 },
    bank: {
      bankCode: "058",
      bankName: "Guaranty Trust Bank",
      accountNumber: "0123456789",
      accountName: "ADEOLA SUPERMARKET LIMITED",
    },
    agreementReference: "AGR-2026-0001",
    ...overrides,
  };
}

/**
 * Runs the full administrative vendor onboarding through the real services: create,
 * verify business, verify settlement account, approve it with a second administrator,
 * then activate.
 */
export async function seedActiveVendor(
  ctx: TestContext,
  overrides: Partial<CreateVendorInput> = {},
): Promise<SeededVendor> {
  const creator = await seedUser(ctx, { roles: ["super_admin"] });
  const verifier = await seedUser(ctx, { roles: ["operations_admin"] });

  const created = await createVendor(ctx.db, ctx.deps, vendorInput(overrides), creator.auth);
  const vendorId = created.vendor.id;

  await verifyBusiness(ctx.db, vendorId, creator.auth);
  const account = await verifyBankAccount(ctx.db, ctx.deps, vendorId, verifier.auth);
  const approver = await seedUser(ctx, { roles: ["super_admin"] });
  await approveBankAccount(ctx.db, vendorId, account.id, approver.auth, "APPROVED", "Documents checked");
  await setVendorStatus(ctx.db, vendorId, "ACTIVE", approver.auth);

  const owner = await seedUser(ctx, { roles: ["vendor_owner"] });
  const { vendorUsers } = await import("@creditpay/database");
  await ctx.db.insert(vendorUsers).values({ vendorId, userId: owner.id, role: "OWNER" });
  owner.auth.vendorId = vendorId;

  return { vendorId, bankAccountId: account.id, owner };
}

/** Login through the real endpoint so tests use the same session path as clients. */
export async function login(ctx: TestContext, email: string): Promise<string> {
  const response = await ctx.app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });
  if (response.status !== 200) {
    throw new Error(`login failed: ${response.status} ${await response.text()}`);
  }
  const body = (await response.json()) as { data: { token: string } };
  return body.data.token;
}

export function authHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

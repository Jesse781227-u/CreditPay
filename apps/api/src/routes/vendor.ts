import type { Hono, MiddlewareHandler } from "hono";
import { zValidator } from "@hono/zod-validator";
import { desc, eq } from "drizzle-orm";
import { transactions, vendorTransfers } from "@creditpay/database";
import {
  DomainError,
  createPurchaseRequestSchema,
} from "@creditpay/shared";
import type { AppDependencies } from "../config";
import type { AppEnv } from "../http";
import { requirePermission } from "../middleware/auth";
import { completeHandover, createPurchaseRequest, getPurchaseRequestForVendor, cancelPurchaseRequest, listVendorTransactions } from "../services/purchases";
import { getVendorById, vendorIdForUser } from "../services/vendors";

async function requireVendorId(deps: AppDependencies, userId: string): Promise<string> {
  const vendorId = await vendorIdForUser(deps.db, userId);
  if (!vendorId) throw new DomainError("FORBIDDEN", "User is not associated with a vendor");
  return vendorId;
}

export function registerVendorRoutes(
  app: Hono<AppEnv>,
  deps: AppDependencies,
  auth: MiddlewareHandler<AppEnv>,
): void {
  app.get("/vendor/profile", auth, requirePermission("vendor.self.read"), async (c) => {
    const user = c.get("user");
    const vendorId = await requireVendorId(deps, user.id);
    return c.json({ data: await getVendorById(deps.db, vendorId) });
  });

  app.post(
    "/vendor/purchase-requests",
    auth,
    requirePermission("vendor.self.purchase.create"),
    zValidator("json", createPurchaseRequestSchema),
    async (c) => {
      const user = c.get("user");
      const result = await createPurchaseRequest(deps.db, deps.config, user, c.req.valid("json"));
      return c.json({ data: result }, 201);
    },
  );

  app.get("/vendor/purchase-requests/:id", auth, requirePermission("vendor.self.read"), async (c) => {
    const user = c.get("user");
    return c.json({ data: await getPurchaseRequestForVendor(deps.db, user, c.req.param("id")) });
  });

  app.post(
    "/vendor/purchase-requests/:id/cancel",
    auth,
    requirePermission("vendor.self.purchase.create"),
    async (c) => {
      const user = c.get("user");
      return c.json({ data: await cancelPurchaseRequest(deps.db, user, c.req.param("id")) });
    },
  );

  app.get("/vendor/transactions", auth, requirePermission("vendor.self.transaction.read"), async (c) => {
    const user = c.get("user");
    const vendorId = await requireVendorId(deps, user.id);
    const rows = await listVendorTransactions(deps.db, vendorId, 50);
    return c.json({
      data: rows.map((row) => ({ ...row, customerReference: `CUS-${row.customerReference.slice(-6)}` })),
    });
  });

  app.get("/vendor/transfers", auth, requirePermission("vendor.self.transaction.read"), async (c) => {
    const user = c.get("user");
    const vendorId = await requireVendorId(deps, user.id);
    const rows = await deps.db
      .select({
        id: vendorTransfers.id,
        reference: vendorTransfers.reference,
        amountKobo: vendorTransfers.amountKobo,
        status: vendorTransfers.status,
        initiatedAt: vendorTransfers.initiatedAt,
        confirmedAt: vendorTransfers.confirmedAt,
      })
      .from(vendorTransfers)
      .where(eq(vendorTransfers.vendorId, vendorId))
      .orderBy(desc(vendorTransfers.initiatedAt))
      .limit(50);
    return c.json({ data: rows });
  });

  /** Vendor confirms the customer walked out with the goods. */
  app.post(
    "/vendor/transactions/:id/handover",
    auth,
    requirePermission("vendor.self.transaction.read"),
    async (c) => {
      const user = c.get("user");
      const vendorId = await requireVendorId(deps, user.id);
      const [row] = await deps.db
        .select()
        .from(transactions)
        .where(eq(transactions.id, c.req.param("id")))
        .limit(1);
      if (!row || row.vendorId !== vendorId) throw new DomainError("NOT_FOUND", "Transaction not found");
      return c.json({ data: await completeHandover(deps.db, row.id, user) });
    },
  );
}

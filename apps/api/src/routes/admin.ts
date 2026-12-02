import type { Hono, MiddlewareHandler } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { vendorBankAccountHistory, vendorBankAccounts } from "@creditpay/database";
import {
  approveBankAccountSchema,
  createVendorSchema,
  proposeBankAccountSchema,
  updateVendorSchema,
} from "@creditpay/shared";
import type { AppDependencies } from "../config";
import type { AppEnv } from "../http";
import { requirePermission, requireRole } from "../middleware/auth";
import { getTransfer, listTransfers } from "../services/transfers";
import {
  approveBankAccount,
  createVendor,
  getVendorById,
  listVendors,
  proposeBankAccountChange,
  setVendorStatus,
  updateVendor,
  verifyBankAccount,
  verifyBusiness,
} from "../services/vendors";

const reasonSchema = z.object({ reason: z.string().trim().max(500).optional() });

export function registerAdminRoutes(
  app: Hono<AppEnv>,
  deps: AppDependencies,
  auth: MiddlewareHandler<AppEnv>,
): void {
  /* ---------------- Vendor lifecycle (creation is super-admin only) ---------------- */

  app.post(
    "/admin/vendors",
    auth,
    requireRole("super_admin"),
    requirePermission("vendor.create"),
    zValidator("json", createVendorSchema),
    async (c) => {
      const actor = c.get("user");
      const result = await createVendor(deps.db, deps, c.req.valid("json"), actor);
      return c.json({ data: result }, 201);
    },
  );

  app.get("/admin/vendors", auth, requirePermission("vendor.read"), async (c) => {
    const limit = Math.min(Number(c.req.query("limit") ?? 20), 100);
    const offset = Math.max(Number(c.req.query("offset") ?? 0), 0);
    const status = c.req.query("status");
    const category = c.req.query("category");
    const search = c.req.query("search");
    const result = await listVendors(deps.db, {
      limit,
      offset,
      ...(status ? { status: status as never } : {}),
      ...(category ? { category } : {}),
      ...(search ? { search } : {}),
    });
    return c.json({ data: result.items, meta: { total: result.total, limit, offset } });
  });

  app.get("/admin/vendors/:id", auth, requirePermission("vendor.read"), async (c) => {
    return c.json({ data: await getVendorById(deps.db, c.req.param("id")) });
  });

  app.patch(
    "/admin/vendors/:id",
    auth,
    requirePermission("vendor.update"),
    zValidator("json", updateVendorSchema),
    async (c) => {
      return c.json({ data: await updateVendor(deps.db, c.req.param("id"), c.req.valid("json"), c.get("user")) });
    },
  );

  app.post(
    "/admin/vendors/:id/verify-business",
    auth,
    requirePermission("vendor.verify_business"),
    zValidator("json", reasonSchema),
    async (c) => {
      const body = c.req.valid("json") as { reason?: string };
      return c.json({ data: await verifyBusiness(deps.db, c.req.param("id"), c.get("user"), body.reason) });
    },
  );

  app.post(
    "/admin/vendors/:id/verify-bank-account",
    auth,
    requirePermission("vendor.verify_bank"),
    zValidator("json", z.object({ accountId: z.string().uuid().optional() })),
    async (c) => {
      return c.json({
        data: await verifyBankAccount(
          deps.db,
          deps,
          c.req.param("id"),
          c.get("user"),
          c.req.valid("json").accountId,
        ),
      });
    },
  );

  app.post(
    "/admin/vendors/:id/approve-bank-account",
    auth,
    requirePermission("vendor.approve_bank"),
    zValidator("json", approveBankAccountSchema.extend({ accountId: z.string().uuid() })),
    async (c) => {
      const body = c.req.valid("json");
      return c.json({
        data: await approveBankAccount(
          deps.db,
          c.req.param("id"),
          body.accountId,
          c.get("user"),
          body.decision,
          body.reason,
        ),
      });
    },
  );

  app.post(
    "/admin/vendors/:id/bank-accounts",
    auth,
    requirePermission("vendor.request_bank_change"),
    zValidator("json", proposeBankAccountSchema),
    async (c) => {
      return c.json(
        {
          data: await proposeBankAccountChange(
            deps.db,
            deps,
            c.req.param("id"),
            c.req.valid("json"),
            c.get("user"),
          ),
        },
        201,
      );
    },
  );

  app.get(
    "/admin/vendors/:id/verification-history",
    auth,
    requirePermission("vendor.read"),
    async (c) => {
      const vendorId = c.req.param("id");
      const [accounts, history] = await Promise.all([
        deps.db
          .select({
            id: vendorBankAccounts.id,
            bankName: vendorBankAccounts.bankName,
            masked: vendorBankAccounts.accountNumberMasked,
            accountName: vendorBankAccounts.accountName,
            verificationStatus: vendorBankAccounts.verificationStatus,
            approvalStatus: vendorBankAccounts.approvalStatus,
            resolvedAccountName: vendorBankAccounts.resolvedAccountName,
            createdAt: vendorBankAccounts.createdAt,
            approvedAt: vendorBankAccounts.approvedAt,
            supersededAt: vendorBankAccounts.supersededAt,
          })
          .from(vendorBankAccounts)
          .where(eq(vendorBankAccounts.vendorId, vendorId))
          .orderBy(desc(vendorBankAccounts.createdAt)),
        deps.db
          .select()
          .from(vendorBankAccountHistory)
          .where(eq(vendorBankAccountHistory.vendorId, vendorId))
          .orderBy(desc(vendorBankAccountHistory.createdAt)),
      ]);
      return c.json({ data: { accounts, history } });
    },
  );

  app.post(
    "/admin/vendors/:id/approve",
    auth,
    requirePermission("vendor.approve"),
    async (c) => {
      return c.json({ data: await setVendorStatus(deps.db, c.req.param("id"), "APPROVED", c.get("user")) });
    },
  );

  app.post(
    "/admin/vendors/:id/activate",
    auth,
    requirePermission("vendor.activate"),
    async (c) => {
      return c.json({ data: await setVendorStatus(deps.db, c.req.param("id"), "ACTIVE", c.get("user")) });
    },
  );

  app.post(
    "/admin/vendors/:id/suspend",
    auth,
    requirePermission("vendor.suspend"),
    zValidator("json", reasonSchema),
    async (c) => {
      const body = c.req.valid("json") as { reason?: string };
      return c.json({
        data: await setVendorStatus(deps.db, c.req.param("id"), "SUSPENDED", c.get("user"), body.reason),
      });
    },
  );

  app.post(
    "/admin/vendors/:id/terminate",
    auth,
    requirePermission("vendor.terminate"),
    zValidator("json", reasonSchema),
    async (c) => {
      const body = c.req.valid("json") as { reason?: string };
      return c.json({
        data: await setVendorStatus(deps.db, c.req.param("id"), "TERMINATED", c.get("user"), body.reason),
      });
    },
  );

  /* ---------------- Transfers ---------------- */

  app.get("/admin/transfers", auth, requirePermission("transfer.read"), async (c) => {
    const limit = Math.min(Number(c.req.query("limit") ?? 20), 100);
    const offset = Math.max(Number(c.req.query("offset") ?? 0), 0);
    const status = c.req.query("status");
    const rows = await listTransfers(deps.db, {
      limit,
      offset,
      ...(status ? { status: status as never } : {}),
    });
    return c.json({ data: rows });
  });

  app.get("/admin/transfers/:id", auth, requirePermission("transfer.read"), async (c) => {
    return c.json({ data: await getTransfer(deps.db, c.req.param("id")) });
  });
}

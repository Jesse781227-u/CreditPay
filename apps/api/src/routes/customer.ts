import type { Hono, MiddlewareHandler } from "hono";
import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { userProfiles, transactions } from "@creditpay/database";
import {
  DomainError,
  authorisePurchaseSchema,
  maskPhone,
} from "@creditpay/shared";
import type { AppDependencies } from "../config";
import type { AppEnv } from "../http";
import { clientMeta, requirePermission } from "../middleware/auth";
import { getCreditPosition } from "../services/credit";
import {
  authorisePurchase,
  getTransactionForCustomer,
  listCustomerTransactions,
} from "../services/purchases";
import { initiateTransfer } from "../services/transfers";

const BLOCKING_TRANSFER_CODES = new Set(["VENDOR_NOT_ELIGIBLE", "VENDOR_BANK_ACCOUNT_NOT_VERIFIED"]);

async function currentTransaction(deps: AppDependencies, id: string) {
  const [row] = await deps.db.select().from(transactions).where(eq(transactions.id, id)).limit(1);
  if (!row) throw new DomainError("INTERNAL", "Transaction disappeared after authorisation");
  return row;
}

export function registerCustomerRoutes(
  app: Hono<AppEnv>,
  deps: AppDependencies,
  auth: MiddlewareHandler<AppEnv>,
): void {
  app.get("/customers/me", auth, requirePermission("customer.self.read"), async (c) => {
    const user = c.get("user");
    const [profile] = await deps.db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.userId, user.id))
      .limit(1);
    return c.json({
      data: {
        id: user.id,
        reference: user.reference,
        email: user.email,
        status: user.status,
        maskedPhone: maskPhone(user.phone),
        firstName: profile?.firstName ?? null,
        lastName: profile?.lastName ?? null,
        residentialAddress: profile?.residentialAddress ?? null,
      },
    });
  });

  app.get("/customers/me/dashboard", auth, requirePermission("customer.self.read"), async (c) => {
    const user = c.get("user");
    const [position, recent] = await Promise.all([
      getCreditPosition(deps.db, user.id),
      listCustomerTransactions(deps.db, user.id, 5),
    ]);
    return c.json({
      data: {
        credit: {
          approvedLimitKobo: position.approvedLimitKobo,
          availableKobo: position.availableKobo,
          reservedKobo: position.reservedKobo,
          outstandingKobo: position.outstandingKobo,
          status: position.status,
        },
        recentPurchases: recent,
        upcomingRepayment: null,
      },
    });
  });

  app.get("/customers/me/transactions", auth, requirePermission("customer.self.read"), async (c) => {
    const user = c.get("user");
    const limit = Math.min(Number(c.req.query("limit") ?? 20), 100);
    return c.json({ data: await listCustomerTransactions(deps.db, user.id, limit) });
  });

  app.get("/customers/me/repayments", auth, requirePermission("customer.self.read"), async (c) => {
    // Repayment schedules arrive with the credit product rules; the endpoint exists so the
    // client contract is stable.
    return c.json({ data: [] });
  });

  /**
   * Customer consent endpoint. Order matters: authorise (reserve credit, pin the vendor
   * bank account) then move money. If the vendor becomes ineligible between the two, the
   * transaction stays authorised with its credit held and is surfaced for operations
   * rather than silently failing.
   */
  app.post(
    "/purchases/authorise",
    auth,
    requirePermission("customer.self.purchase.authorise"),
    zValidator("json", authorisePurchaseSchema),
    async (c) => {
      const user = c.get("user");
      const result = await authorisePurchase(deps.db, deps.config, user, c.req.valid("json"), clientMeta(c));

      let transfer: Awaited<ReturnType<typeof initiateTransfer>> | null = null;
      let blocked: { code: string; message: string } | null = null;
      try {
        transfer = await initiateTransfer(deps.db, deps, result.transaction.id, null);
      } catch (error) {
        if (error instanceof DomainError && BLOCKING_TRANSFER_CODES.has(error.code)) {
          blocked = { code: error.code, message: error.message };
        } else {
          throw error;
        }
      }

      return c.json(
        {
          data: {
            transaction: await currentTransaction(deps, result.transaction.id),
            replayed: result.replayed,
            position: result.position,
            transfer,
            paymentBlocked: blocked,
          },
        },
        blocked ? 202 : 201,
      );
    },
  );

  app.get("/purchases/:id", auth, async (c) => {
    const user = c.get("user");
    const transaction = await getTransactionForCustomer(deps.db, user.id, c.req.param("id"));
    return c.json({ data: transaction });
  });

  app.get("/purchases", auth, requirePermission("customer.self.read"), async (c) => {
    const user = c.get("user");
    const limit = Math.min(Number(c.req.query("limit") ?? 20), 100);
    return c.json({ data: await listCustomerTransactions(deps.db, user.id, limit) });
  });
}

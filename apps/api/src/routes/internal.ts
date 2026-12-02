import type { Hono } from "hono";
import { z } from "zod";
import { DomainError } from "@creditpay/shared";
import { timingSafeEqual } from "../lib/crypto";
import type { AppDependencies } from "../config";
import type { AppEnv } from "../http";
import { initiateTransfer } from "../services/transfers";

const bodySchema = z.object({ transactionId: z.string().uuid() });

/**
 * Service-to-service payout entrypoint. It is not a beneficiary endpoint: the body can
 * only name a transaction, and every destination detail is loaded from the database.
 */
export function registerInternalRoutes(app: Hono<AppEnv>, deps: AppDependencies): void {
  app.post("/internal/transfers/vendor", async (c) => {
    const provided = c.req.header("x-internal-secret") ?? "";
    if (!timingSafeEqual(provided, deps.config.internalServiceSecret)) {
      throw new DomainError("UNAUTHENTICATED", "Invalid internal credentials");
    }

    const parsed = bodySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new DomainError("VALIDATION_FAILED", "transactionId is required");

    const transfer = await initiateTransfer(deps.db, deps, parsed.data.transactionId, null);
    return c.json({ data: transfer });
  });
}

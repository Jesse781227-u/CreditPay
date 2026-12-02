import type { Hono } from "hono";
import type { AppDependencies } from "../config";
import type { AppEnv } from "../http";
import { handleTransferWebhook } from "../services/transfers";

export function registerWebhookRoutes(app: Hono<AppEnv>, deps: AppDependencies): void {
  /**
   * Provider callbacks are authenticated by signature over the raw body, then deduped on
   * (provider, providerEventId). A duplicate is acknowledged with 200 so the provider
   * stops retrying, but it never moves money or posts a journal.
   */
  app.post("/webhooks/transfers/:provider", async (c) => {
    const rawBody = await c.req.text();
    if (rawBody.length > 64 * 1024) {
      return c.json({ error: { code: "VALIDATION_FAILED", message: "Payload too large" } }, 413);
    }
    const headers: Record<string, string> = {};
    c.req.raw.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    const outcome = await handleTransferWebhook(deps.db, deps, c.req.param("provider"), rawBody, headers);
    return c.json({ data: outcome });
  });
}

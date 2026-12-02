import { createDatabase } from "@creditpay/database";
import { buildApp } from "./app";
import type { AppConfig } from "./config";
import { MockIdentityProvider } from "./integrations/identity/mock";
import { MockSmsProvider } from "./integrations/sms/mock";
import { MockPaymentProvider } from "./integrations/payments/mock";
import { expireStalePurchaseRequests } from "./services/purchases";

export interface Env {
  HYPERDRIVE: { connectionString: string };
  ENVIRONMENT: "local" | "development" | "staging" | "production";
  SESSION_TTL_HOURS: string;
  PURCHASE_REQUEST_TTL_SECONDS: string;
  HANDOVER_WINDOW_HOURS: string;
  MAX_PURCHASE_AMOUNT_KOBO: string;
  BANK_ENCRYPTION_KEY: string;
  INTERNAL_SERVICE_SECRET: string;
  TRANSFER_WEBHOOK_SECRET: string;
  REPAYMENT_WEBHOOK_SECRET: string;
  PAYMENTS_PROVIDER: string;
  IDENTITY_PROVIDER: string;
}

function configFrom(env: Env): AppConfig {
  return {
    environment: env.ENVIRONMENT,
    sessionTtlHours: Number(env.SESSION_TTL_HOURS ?? 12),
    purchaseRequestTtlSeconds: Number(env.PURCHASE_REQUEST_TTL_SECONDS ?? 600),
    handoverWindowHours: Number(env.HANDOVER_WINDOW_HOURS ?? 24),
    maxPurchaseAmountKobo: Number(env.MAX_PURCHASE_AMOUNT_KOBO ?? 50_000_000),
    bankEncryptionKey: env.BANK_ENCRYPTION_KEY,
    internalServiceSecret: env.INTERNAL_SERVICE_SECRET,
    transferWebhookSecret: env.TRANSFER_WEBHOOK_SECRET,
    repaymentWebhookSecret: env.REPAYMENT_WEBHOOK_SECRET,
  };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (env.PAYMENTS_PROVIDER !== "mock") {
      // The transfer provider is still an open business decision. Refuse to start rather
      // than silently running a payout path that has not been contracted.
      return Response.json(
        {
          error: {
            code: "INTERNAL",
            message:
              "No payout provider is configured. Set PAYMENTS_PROVIDER=mock for non-production environments.",
          },
        },
        { status: 503 },
      );
    }

    const { db } = createDatabase(env.HYPERDRIVE.connectionString);
    const app = buildApp({
      db,
      config: configFrom(env),
      payments: new MockPaymentProvider(env.TRANSFER_WEBHOOK_SECRET),
      identity: new MockIdentityProvider(),
      // Codes are only printed for local development; elsewhere the mock delivers nothing.
      sms: new MockSmsProvider(
        env.ENVIRONMENT === "local" ? ({ to, message }) => console.log(`[sms to ${to}] ${message}`) : undefined,
      ),
    });
    return app.fetch(request, env, ctx);
  },

  /** Queue-scheduled housekeeping; also safe to invoke manually in staging. */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const { db, close } = createDatabase(env.HYPERDRIVE.connectionString);
    ctx.waitUntil(
      expireStalePurchaseRequests(db).finally(() => {
        void close();
      }),
    );
  },
} satisfies ExportedHandler<Env>;

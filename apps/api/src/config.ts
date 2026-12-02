import type { Role } from "@creditpay/shared";

export interface AppConfig {
  /** Lifetime of a customer session token. */
  sessionTtlHours: number;
  /** How long a vendor-generated purchase request stays authorisable. */
  purchaseRequestTtlSeconds: number;
  /** Minimum delay before a purchase request can no longer be authorised. */
  maxPurchaseAmountKobo: number;
  /** Goods are expected within this window after a confirmed transfer. */
  handoverWindowHours: number;
  /** AES-256-GCM key (base64, 32 bytes) for settlement account numbers. */
  bankEncryptionKey: string;
  /** Shared secret for the internal transfer endpoint and provider webhooks. */
  internalServiceSecret: string;
  transferWebhookSecret: string;
  repaymentWebhookSecret: string;
  environment: "local" | "development" | "staging" | "production";
}

export const defaultConfig: AppConfig = {
  sessionTtlHours: 12,
  purchaseRequestTtlSeconds: 600,
  maxPurchaseAmountKobo: 50_000_000, // ₦500,000
  handoverWindowHours: 24,
  bankEncryptionKey: "",
  internalServiceSecret: "",
  transferWebhookSecret: "",
  repaymentWebhookSecret: "",
  environment: "local",
};

export interface AuthUser {
  id: string;
  reference: string;
  roles: Role[];
  email: string;
  phone: string;
  status: string;
  vendorId: string | null;
}

export interface AppDependencies {
  db: import("@creditpay/database").Database;
  config: AppConfig;
  payments: import("./integrations/payments/provider").PaymentProvider;
  identity: import("./integrations/identity/provider").IdentityProvider;
  sms: import("./integrations/sms/provider").SmsProvider;
  clock?: () => Date;
}

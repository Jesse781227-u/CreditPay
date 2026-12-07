import type { AddressLookup } from "./integrations/address/provider";
import type { Db } from "./db/client";
import type { EmailProvider } from "./integrations/email/provider";
import type { PasskeyVerifier } from "./integrations/passkey/verifier";
import type { PushSender } from "./integrations/push/sender";
import type { SmsProvider } from "./integrations/sms/provider";

export interface Config {
  environment: "local" | "staging" | "production";
  /** Public origin of the site, used in emailed links, e.g. https://creditpay.ng */
  publicUrl: string;
  /** Signs sign-in links, phone codes and unsubscribe links. 32+ characters outside local. */
  secret: string;
  /** VAPID public key handed to browsers so they can subscribe to push. */
  vapidPublicKey: string;
  /**
   * Passkey domain, e.g. creditpay.ng: passkeys work on it and every subdomain (app.creditpay.ng,
   * and creditpay.ng itself for apps installed there). Defaults to PUBLIC_URL's host.
   */
  rpId?: string;
}

export interface Deps {
  db: Db;
  config: Config;
  email: EmailProvider;
  sms: SmsProvider;
  push: PushSender;
  address: AddressLookup;
  /** Checks passkey signatures. Defaults to SimpleWebAuthn; tests swap in a stand-in. */
  passkeys?: PasskeyVerifier;
  clock?: () => Date;
}

export type AppEnv = {
  Variables: {
    staff: { id: string; email: string; name: string; role: string };
    requestId: string;
    /** Set on /waitlist routes: the device key this request proved it holds, or null. */
    deviceKey: string | null;
  };
};

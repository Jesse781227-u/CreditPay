import { join } from "node:path";
import { migrate, sqliteD1 } from "../dev/sqlite-d1";
import { createApp } from "../src/app";
import type { Deps } from "../src/config";
import { createDb, type Db } from "../src/db/client";
import { staffUsers } from "../src/db/schema";
import { MockEmailProvider } from "../src/integrations/email/mock";
import { MockPushSender } from "../src/integrations/push/sender";
import { MockAddressLookup } from "../src/integrations/address/mock";
import { MockSmsProvider } from "../src/integrations/sms/mock";
import { hashPassword } from "../src/lib/crypto";
import type { PasskeyVerifier } from "../src/integrations/passkey/verifier";

/**
 * Stands in for the authenticator's signature check: a response is "signed" when its signature is
 * "good". Everything else (challenge, origin, ceremony type, accounts, device moves) is the real code.
 */
export const fakePasskeys: PasskeyVerifier = {
  async register(response) {
    if ((response.response as { attestationObject?: string }).attestationObject !== "good") return null;
    return { id: response.id, publicKey: `pk-${response.id}`, counter: 0, transports: ["internal", "hybrid"] };
  },
  async authenticate(response, _check, passkey) {
    if ((response.response as { signature?: string }).signature !== "good" || passkey.publicKey !== `pk-${response.id}`) return null;
    return passkey.counter + 1;
  },
};

export interface TestContext {
  db: Db;
  deps: Deps;
  app: ReturnType<typeof createApp>;
  email: MockEmailProvider;
  sms: MockSmsProvider;
  push: MockPushSender;
  address: MockAddressLookup;
  close: () => Promise<void>;
}

const MIGRATIONS = join(import.meta.dirname, "..", "migrations");

/** A fresh in-memory SQLite (the engine D1 runs) with every migration applied. */
export async function createTestContext(): Promise<TestContext> {
  const d1 = sqliteD1();
  migrate(d1, MIGRATIONS);
  const db = createDb(d1);
  const email = new MockEmailProvider();
  const sms = new MockSmsProvider();
  const push = new MockPushSender();
  const address = new MockAddressLookup();
  const deps: Deps = {
    db,
    email,
    sms,
    push,
    address,
    passkeys: fakePasskeys,
    config: {
      environment: "local",
      publicUrl: "https://creditpay.test",
      secret: "test-secret-that-is-long-enough-to-pass-checks",
      vapidPublicKey: "",
      rpId: "creditpay.test",
    },
  };
  return { db, deps, app: createApp(deps), email, sms, push, address, close: async () => d1.close() };
}

let counter = 0;
export async function seedStaff(ctx: TestContext, role: string): Promise<{ email: string; password: string }> {
  counter += 1;
  const email = `staff${counter}@creditpay.test`;
  const password = "correct horse battery";
  await ctx.db.insert(staffUsers).values({ email, name: `Staff ${counter}`, role, passwordHash: await hashPassword(password) });
  return { email, password };
}

export async function staffToken(ctx: TestContext, role: string): Promise<string> {
  const { email, password } = await seedStaff(ctx, role);
  const response = await ctx.app.request("/api/v1/staff/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const body = (await response.json()) as { data: { token: string } };
  return body.data.token;
}

/** A simulated phone: holds a P-256 key and signs requests the way apps/web/src/device.ts does. */
export interface TestDevice {
  key: string;
  sign: (method: string, pathAndQuery: string, body: string, at?: number) => Promise<Record<string, string>>;
}

const b64url = (bytes: ArrayBuffer) => Buffer.from(bytes).toString("base64url");

export async function newDevice(): Promise<TestDevice> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])) as CryptoKeyPair;
  const key = b64url((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  return {
    key,
    async sign(method, pathAndQuery, body, at = Date.now()) {
      const bodyHash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body))).toString("hex");
      const payload = `${method.toUpperCase()}\n${pathAndQuery}\n${at}\n${bodyHash}`;
      const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(payload));
      return { "x-device-key": key, "x-device-time": String(at), "x-device-signature": b64url(signature) };
    },
  };
}

import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { Database } from "@creditpay/database";
import * as schema from "@creditpay/database/schema";
import { buildApp } from "../src/app";
import { defaultConfig } from "../src/config";
import { MockIdentityProvider } from "../src/integrations/identity/mock";
import { MockPaymentProvider } from "../src/integrations/payments/mock";
import { MockSmsProvider } from "../src/integrations/sms/mock";

/**
 * The real routes and SQL on an in-memory Postgres, for building the PWAs without
 * Cloudflare or a database. Data disappears on restart and text messages print here.
 */
const port = Number(process.env.PORT ?? 8787);
const migrations = new URL("../../../packages/database/migrations/", import.meta.url);
const secret = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");

const client = new PGlite();
for (const file of readdirSync(migrations).filter((name) => name.endsWith(".sql")).sort()) {
  await client.exec(readFileSync(new URL(file, migrations), "utf8"));
}

const app = buildApp({
  db: drizzle(client, { schema }) as unknown as Database,
  config: {
    ...defaultConfig,
    bankEncryptionKey: secret(),
    internalServiceSecret: secret(),
    transferWebhookSecret: secret(),
    repaymentWebhookSecret: secret(),
  },
  payments: new MockPaymentProvider(secret()),
  identity: new MockIdentityProvider(),
  sms: new MockSmsProvider(({ to, message }) => console.log(`[sms to ${to}] ${message}`)),
});

createServer(async (request, response) => {
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const result = await app.fetch(
      new Request(`http://127.0.0.1:${port}${request.url}`, {
        method: request.method ?? "GET",
        headers: request.headers as Record<string, string>,
        ...(chunks.length > 0 ? { body: Buffer.concat(chunks) } : {}),
      }),
    );
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`CreditPay API (local, in-memory): http://127.0.0.1:${port}`));

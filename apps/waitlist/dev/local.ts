import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app";
import type { Deps } from "../src/config";
import { createDb } from "../src/db/client";
import { staffUsers } from "../src/db/schema";
import { PhotonAddressLookup } from "../src/integrations/address/photon";
import { MockEmailProvider } from "../src/integrations/email/mock";
import { ResendEmailProvider } from "../src/integrations/email/resend";
import { MockPushSender, WebPushSender } from "../src/integrations/push/sender";
import { MockSmsProvider } from "../src/integrations/sms/mock";
import { hashPassword } from "../src/lib/crypto";
import { absoluteShareMeta } from "../src/lib/share-meta";
import { dispatchNotifications } from "../src/services/campaigns";
import { migrate, sqliteD1 } from "./sqlite-d1";

/**
 * The waitlist Worker on Node, for machines where `wrangler dev` cannot start.
 * Same routes and SQL; data lives in apps/waitlist/.local/waitlist.sqlite.
 * Emails and text messages are printed here instead of sent, unless RESEND_API_KEY and EMAIL_FROM are set.
 *
 * It also runs the hosted preview on Render (render.yaml). There, settings come from the environment,
 * which overrides .dev.vars; DATA_DIR holds the SQLite file and HOST=0.0.0.0 accepts outside traffic.
 */
const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const port = Number(process.env.PORT ?? 8789);
const webDist = join(root, "..", "web", "dist");

function devVars(): Record<string, string> {
  const file = join(root, ".dev.vars");
  if (!existsSync(file)) return {};
  return Object.fromEntries(
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((line) => /^\s*([A-Z_]+)\s*=\s*"?(.*?)"?\s*$/.exec(line))
      .filter((match): match is RegExpExecArray => Boolean(match))
      .map((match) => [match[1] as string, match[2] as string]),
  );
}

const vars: Record<string, string | undefined> = { ...devVars(), ...process.env };
const host = vars.HOST ?? "127.0.0.1";
const publicUrl = (vars.PUBLIC_URL ?? vars.RENDER_EXTERNAL_URL ?? `http://127.0.0.1:${vars.WEB_PORT ?? 4319}`).replace(/\/+$/, "");
const dataDir = vars.DATA_DIR ?? join(root, ".local");
mkdirSync(dataDir, { recursive: true });
const d1 = sqliteD1(join(dataDir, "waitlist.sqlite"));
migrate(d1, join(root, "migrations"));
const db = createDb(d1);

const deps: Deps = {
  db,
  config: { environment: "local", publicUrl, secret: vars.INTERNAL_SERVICE_SECRET ?? "local-only-secret-not-for-production-use", vapidPublicKey: vars.VAPID_PUBLIC_KEY ?? "" },
  email:
    vars.RESEND_API_KEY && vars.EMAIL_FROM
      ? new ResendEmailProvider(vars.RESEND_API_KEY, vars.EMAIL_FROM)
      : new MockEmailProvider((message) => {
          const link = /href="([^"]*(?:link=|unsubscribe)[^"]*)"/.exec(message.html)?.[1]?.replace(/&amp;/g, "&");
          console.log(`\n[email] to ${message.to}: ${message.subject}${link ? `\n        ${link}` : ""}`);
        }),
  sms: new MockSmsProvider((message) => console.log(`\n[sms] to ${message.to}: ${message.message}`)),
  push:
    vars.VAPID_PUBLIC_KEY && vars.VAPID_PRIVATE_KEY
      ? new WebPushSender({ subject: vars.VAPID_SUBJECT ?? "mailto:dev@localhost", publicKey: vars.VAPID_PUBLIC_KEY, privateKey: vars.VAPID_PRIVATE_KEY })
      : new MockPushSender(),
  address: new PhotonAddressLookup(vars.PHOTON_URL),
};

// A staff login for /admin. Anywhere but this machine, ADMIN_EMAIL and ADMIN_PASSWORD must be set.
if (host !== "127.0.0.1" && !(vars.ADMIN_EMAIL && vars.ADMIN_PASSWORD && vars.ADMIN_PASSWORD.length >= 12)) {
  throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) before serving beyond 127.0.0.1");
}
const ADMIN = { email: vars.ADMIN_EMAIL ?? "admin@creditpay.local", password: vars.ADMIN_PASSWORD ?? "LocalAdmin123!" };
const [existing] = await db.select().from(staffUsers).where(eq(staffUsers.email, ADMIN.email));
if (!existing) {
  await db.insert(staffUsers).values({ email: ADMIN.email, name: "Local Admin", role: "super_admin", passwordHash: await hashPassword(ADMIN.password) });
}

const app = createApp(deps);
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  if (!url.pathname.startsWith("/api/")) {
    // The built site, like the Worker's asset binding. During development Vite serves it instead.
    const wanted = normalize(join(webDist, decodeURIComponent(url.pathname)));
    const file = wanted.startsWith(webDist) && existsSync(wanted) && extname(wanted) ? wanted : join(webDist, "index.html");
    if (!existsSync(file)) {
      res.writeHead(404).end("Run `pnpm --filter @creditpay/web build`, or open the Vite dev server instead.");
      return;
    }
    const type = TYPES[extname(file)] ?? "application/octet-stream";
    const body = extname(file) === ".html" ? absoluteShareMeta(readFileSync(file, "utf8"), publicUrl) : readFileSync(file);
    res.writeHead(200, { "content-type": type }).end(body);
    return;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) if (typeof value === "string") headers.set(key, value);
  headers.set("cf-connecting-ip", req.socket.remoteAddress ?? "127.0.0.1");
  const response = await app.fetch(
    new Request(url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method ?? "GET") ? undefined : Buffer.concat(chunks) }),
  );
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, host, () => {
  console.log(`CreditPay waitlist API on http://${host}:${port} (D1 schema on SQLite), public at ${publicUrl}`);
  if (host === "127.0.0.1") console.log(`Staff login for /admin: ${ADMIN.email} / ${ADMIN.password}`);
});

// Stands in for the every-minute cron trigger.
setInterval(() => {
  dispatchNotifications(deps, { emails: 400, pushes: 300 })
    .then((sent) => {
      if (sent.emails || sent.pushes) console.log(`[cron] sent ${sent.emails} emails, ${sent.pushes} pushes`);
    })
    .catch((error) => console.error("[cron]", error));
}, 15_000);

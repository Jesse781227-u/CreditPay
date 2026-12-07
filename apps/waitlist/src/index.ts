import { servePage } from "./lib/share-meta";
import { PhotonAddressLookup } from "./integrations/address/photon";
import { createApp } from "./app";
import type { Config, Deps } from "./config";
import { createDb } from "./db/client";
import { MockEmailProvider } from "./integrations/email/mock";
import type { EmailProvider } from "./integrations/email/provider";
import { ResendEmailProvider } from "./integrations/email/resend";
import { MockPushSender, WebPushSender, type PushSender } from "./integrations/push/sender";
import { MockSmsProvider } from "./integrations/sms/mock";
import type { SmsProvider } from "./integrations/sms/provider";
import { TermiiSmsProvider } from "./integrations/sms/termii";
import { dispatchNotifications } from "./services/campaigns";

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  ENVIRONMENT: Config["environment"];
  PUBLIC_URL: string;
  INTERNAL_SERVICE_SECRET?: string;
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
  TERMII_API_KEY?: string;
  TERMII_SENDER_ID?: string;
  TERMII_BASE_URL?: string;
  VAPID_SUBJECT?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** Passkey domain, e.g. creditpay.ng (covers app.creditpay.ng too). Defaults to PUBLIC_URL's host. */
  WEBAUTHN_RP_ID?: string;
  /** Optional: a self-hosted Photon server for address search. Defaults to the public one. */
  PHOTON_URL?: string;
}

/** The page with full links in its share-preview tags (see lib/share-meta.ts). */
async function withShareMeta(response: Response, env: Env, url: URL): Promise<Response> {
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) return response;
  const html = servePage(await response.text(), env.ENVIRONMENT === "local" ? url.origin : env.PUBLIC_URL, url);
  const headers = new Headers(response.headers);
  // The staff pages stay out of search results.
  if (url.pathname.startsWith("/admin")) headers.set("x-robots-tag", "noindex, nofollow");
  return new Response(html, { status: response.status, headers });
}

/** The member app: /app and everything under it. */
function isAppPath(pathname: string): boolean {
  return pathname === "/app" || pathname.startsWith("/app/");
}

const LOCAL_SECRET = "local-only-secret-not-for-production-use";

/** Without real keys, messages are printed to the wrangler console so local testing still works. */
function providers(env: Env): Pick<Deps, "email" | "sms" | "push" | "address"> {
  const local = env.ENVIRONMENT === "local";
  const email: EmailProvider =
    env.RESEND_API_KEY && env.EMAIL_FROM
      ? new ResendEmailProvider(env.RESEND_API_KEY, env.EMAIL_FROM)
      : new MockEmailProvider((message) => {
          if (!local) return;
          const link = /href="([^"]*(?:link=|unsubscribe)[^"]*)"/.exec(message.html)?.[1]?.replace(/&amp;/g, "&");
          console.log(`[email] to ${message.to}: ${message.subject}${link ? `\n        ${link}` : ""}`);
        });
  const sms: SmsProvider =
    env.TERMII_API_KEY && env.TERMII_SENDER_ID && env.TERMII_BASE_URL
      ? new TermiiSmsProvider({ apiKey: env.TERMII_API_KEY, senderId: env.TERMII_SENDER_ID, baseUrl: env.TERMII_BASE_URL })
      : new MockSmsProvider((message) => {
          if (local) console.log(`[sms] to ${message.to}: ${message.message}`);
        });
  const push: PushSender =
    env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
      ? new WebPushSender({ subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY })
      : new MockPushSender();
  return { email, sms, push, address: new PhotonAddressLookup(env.PHOTON_URL) };
}

function deps(env: Env): Deps | null {
  const local = env.ENVIRONMENT === "local";
  const secret = env.INTERNAL_SERVICE_SECRET ?? (local ? LOCAL_SECRET : "");
  if (!local && secret.length < 32) return null;
  return {
    db: createDb(env.DB),
    config: {
      environment: env.ENVIRONMENT,
      publicUrl: env.PUBLIC_URL.replace(/\/+$/, ""),
      secret,
      vapidPublicKey: env.VAPID_PUBLIC_KEY ?? "",
      rpId: env.WEBAUTHN_RP_ID,
    },
    ...providers(env),
  };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    // One address for the waitlist app: pages opened at creditpay.ng, www or the old workers.dev address
    // move to app.creditpay.ng. A temporary (302) redirect, so browsers don't remember it once
    // creditpay.ng has its own site.
    // Apps already installed from an old address keep running there: a phone keeps each address's
    // sign-in separately, so moving them would sign members out. So /app pages and the files they load
    // are still served on old addresses; in a browser tab the page itself moves to app.creditpay.ng
    // (main.tsx), and only the installed app stays. The API answers on every host.
    const canonical = env.ENVIRONMENT === "local" ? null : new URL(env.PUBLIC_URL);
    const oldAddress = canonical !== null && url.host !== canonical.host;
    if (
      oldAddress &&
      !url.pathname.startsWith("/api/") &&
      !isAppPath(url.pathname) &&
      !/\.[a-z0-9]+$/i.test(url.pathname) &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      return Response.redirect(`${canonical.origin}${url.pathname}${url.search}`, 302);
    }
    if (!url.pathname.startsWith("/api/")) {
      if (!env.ASSETS) return new Response("Not found", { status: 404 });
      const asset = await env.ASSETS.fetch(request);
      // Client-side routes (/app, /admin, ...) get the app shell.
      const page =
        asset.status === 404 && request.method === "GET"
          ? await withShareMeta(await env.ASSETS.fetch(new Request(new URL("/", url), request)), env, url)
          : await withShareMeta(asset, env, url);
      if (!oldAddress) return page;
      // Old addresses stay out of search results.
      const headers = new Headers(page.headers);
      headers.set("x-robots-tag", "noindex, nofollow");
      return new Response(page.body, { status: page.status, headers });
    }
    const resolved = deps(env);
    if (!resolved) {
      console.error("INTERNAL_SERVICE_SECRET is missing or shorter than 32 characters");
      return Response.json({ error: { code: "INTERNAL", message: "Service is not configured" } }, { status: 503 });
    }
    return createApp(resolved).fetch(request, env, ctx);
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const resolved = deps(env);
    if (!resolved) return;
    ctx.waitUntil(
      dispatchNotifications(resolved).then((result) => {
        if (result.emails || result.pushes) console.log(JSON.stringify({ message: "notifications sent", ...result }));
      }),
    );
  },
};

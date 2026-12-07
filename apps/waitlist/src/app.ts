import { eq, sql } from "drizzle-orm";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { zValidator as baseValidator } from "@hono/zod-validator";
import { z, ZodError, type ZodSchema } from "zod";
import {
  createCampaignSchema,
  DomainError,
  emailLinkSchema,
  hasPermission,
  joinWaitlistSchema,
  preferencesSchema,
  pushSubscriptionSchema,
  REFERRAL_CODE_PATTERN,
  requestEmailLinkSchema,
  verifyPhoneSchema,
  type Permission,
  type Role,
} from "@creditpay/shared";
import type { AppEnv, Deps } from "./config";
import { cancelCampaign, createCampaign, listCampaigns, previewCampaign } from "./services/campaigns";
import { listActivity, logActivity } from "./services/activity";
import { waitlistMembers } from "./db/schema";
import { verifyDevice } from "./lib/device";
import { gazetteerSearch } from "./integrations/address/gazetteer";
import { memberNotifications } from "./services/inbox";
import { passkeyLogin, passkeyLoginOptions, passkeyRegistrationOptions, registerPasskey, rpId } from "./services/passkeys";
import { waitlistCsv, waitlistSummary } from "./services/report";
import { staffForToken, staffLogin, staffLogout } from "./services/staff";
import {
  leaderboard,
  findMembers,
  joinWaitlist,
  releaseDevice,
  memberForToken,
  memberView,
  redeemLink,
  referrerName,
  removePushSubscription,
  requestSignInLink,
  updatePreferences,
  savePushSubscription,
  emailLive,
  signInLink,
  sendPhoneCode,
  signOut,
  unsubscribeEmail,
  verifyPhoneCode,
  type RequestMeta,
} from "./services/waitlist";

/** Validation failures go through the one error shape below. */
const valid = <T extends ZodSchema>(schema: T) =>
  baseValidator("json", schema, (result) => {
    if (!result.success) throw result.error;
  });

function bearer(c: Context): string {
  const header = c.req.header("authorization") ?? "";
  return header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
}

/** Cloudflare attaches the caller's approximate location to every request. */
function requestMeta(c: Context<AppEnv>): RequestMeta {
  const cf = (c.req.raw as Request & { cf?: Record<string, unknown> }).cf;
  const text = (value: unknown) => (typeof value === "string" && value ? value.slice(0, 80) : null);
  return {
    ip: c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: c.req.header("user-agent") ?? null,
    deviceKey: c.get("deviceKey") ?? null,
    geo: { country: text(cf?.country), region: text(cf?.region), city: text(cf?.city) },
  };
}

function unsubscribePage(message: string, form?: { m: string; s: string }): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CreditPay emails</title></head>
<body style="margin:0;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;background:#fff;color:#111">
<main style="max-width:340px;padding:24px;text-align:center"><p style="font-size:18px;line-height:26px">${message}</p>${
    form
      ? `<form method="post"><input type="hidden" name="m" value="${form.m}"><input type="hidden" name="s" value="${form.s}"><button style="margin-top:12px;width:100%;height:50px;border:0;border-radius:25px;background:#ee8e06;color:#fff;font-size:16px;font-weight:600">Unsubscribe</button></form>`
      : `<a href="/" style="color:#ee8e06">Back to CreditPay</a>`
  }</main></body></html>`;
}

function errorHandler(error: Error, c: Context): Response {
  if (error instanceof DomainError) return c.json(error.toJSON(), error.status as 400);
  if (error instanceof ZodError) {
    return c.json(
      {
        error: {
          code: "VALIDATION_FAILED",
          message: "Request validation failed",
          details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
        },
      },
      400,
    );
  }
  if (error instanceof HTTPException) {
    return c.json({ error: { code: error.status === 404 ? "NOT_FOUND" : "FORBIDDEN", message: error.message } }, error.status);
  }
  const requestId = c.get("requestId");
  console.error(JSON.stringify({ level: "error", requestId, message: error.message, stack: error.stack }));
  return c.json({ error: { code: "INTERNAL", message: "An unexpected error occurred", requestId } }, 500);
}

/** Member and campaign ids. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Why staff released a phone. Kept with the log entry. */
const RELEASE_REASONS = ["lost_or_stolen", "new_phone", "reset_phone", "other"] as const;

export function createApp(deps: Deps): Hono<AppEnv> {
  const app = new Hono<AppEnv>().basePath("/api/v1");
  app.onError(errorHandler);
  app.notFound((c) => c.json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
  app.use(async (c, next) => {
    const incoming = c.req.header("x-request-id");
    const requestId = incoming && incoming.length <= 100 ? incoming : crypto.randomUUID();
    c.set("requestId", requestId);
    await next();
    c.header("x-request-id", requestId);
    c.header("cache-control", c.res.headers.get("cache-control") ?? "no-store");
    // Nothing under /api belongs in search results.
    c.header("x-robots-tag", "noindex, nofollow");
  });

  app.get("/health", (c) => c.json({ data: { ok: true } }));

  /**
   * The web manifest with the referral code in start_url. An app added to an iPhone Home Screen
   * gets its own storage, apart from Safari, so this is how the invite survives the install.
   * Keep in step with apps/web/public/manifest.webmanifest.
   */
  app.get("/manifest.webmanifest", (c) => {
    const ref = (c.req.query("ref") ?? "").toUpperCase();
    const startUrl = REFERRAL_CODE_PATTERN.test(ref) ? `/app?ref=${ref}` : "/app";
    c.header("content-type", "application/manifest+json");
    c.header("cache-control", "public, max-age=3600");
    return c.body(
      JSON.stringify({
        id: "/",
        name: "CreditPay",
        short_name: "CreditPay",
        description: "Your everyday purchases, covered beyond payday.",
        start_url: startUrl,
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#ffffff",
        theme_color: "#ffffff",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      }),
    );
  });

  // Every waitlist request may carry a device signature; check it once here.
  app.use("/waitlist/*", async (c, next) => {
    const body = ["GET", "HEAD"].includes(c.req.method) ? "" : await c.req.text();
    c.set("deviceKey", await verifyDevice(c.req.raw, body, deps.clock?.() ?? new Date()));
    await next();
  });

  /* ---------------- Public ---------------- */

  app.get("/waitlist/config", (c) =>
    c.json({ data: { vapidPublicKey: deps.config.vapidPublicKey || null, emailEnabled: emailLive(deps), passkeyDomain: rpId(deps) } }),
  );

  // Address suggestions while typing. Nothing typed here is stored or logged.
  app.get("/waitlist/address", async (c) => {
    const q = (c.req.query("q") ?? "").trim().replace(/\s+/g, " ");
    if (q.length < 3 || q.length > 120) return c.json({ data: [] });
    c.header("Cache-Control", "private, max-age=3600");
    // quick=1: only the built-in list of well-known areas, answered at once while the full search runs.
    if (c.req.query("quick") === "1") return c.json({ data: gazetteerSearch(q) });
    return c.json({ data: await deps.address.search(q) });
  });

  // How many are waiting, for the landing page. Hidden below 500, where a small number would put people off.
  app.get("/waitlist/count", async (c) => {
    const [row] = await deps.db.all<{ n: number }>(sql`select count(*) as n from waitlist_members`);
    const n = Number(row?.n ?? 0);
    c.header("Cache-Control", "public, max-age=300");
    return c.json({ data: { count: n >= 500 ? n : null } });
  });

  app.get("/waitlist/referrer/:code", async (c) => {
    const code = c.req.param("code").toUpperCase();
    const name = REFERRAL_CODE_PATTERN.test(code) ? await referrerName(deps, code) : null;
    return c.json({ data: { firstName: name } });
  });

  app.post("/waitlist", valid(joinWaitlistSchema), async (c) => {
    return c.json({ data: await joinWaitlist(deps, c.req.valid("json"), requestMeta(c)) }, 201);
  });

  app.post("/waitlist/link", valid(emailLinkSchema), async (c) => {
    return c.json({ data: await redeemLink(deps, c.req.valid("json").token, c.get("deviceKey"), c.req.header("user-agent") ?? null) });
  });

  // Fingerprint/face sign-in after a reinstall (services/passkeys.ts). The browser's passkey response
  // is checked field by field there, so only its outline is validated here.
  const passkeyResponse = z.object({ response: z.object({ id: z.string().max(1500) }).passthrough() });

  app.post("/waitlist/passkey/options", async (c) => c.json({ data: await passkeyLoginOptions(deps) }));

  app.post("/waitlist/passkey/signin", valid(passkeyResponse), async (c) => {
    const { response } = c.req.valid("json");
    return c.json({ data: await passkeyLogin(deps, response as never, c.get("deviceKey"), c.req.header("user-agent") ?? null) });
  });

  app.post("/waitlist/signin", valid(requestEmailLinkSchema), async (c) => {
    await requestSignInLink(deps, c.req.valid("json").email);
    return c.json({ data: { ok: true } });
  });

  app.get("/waitlist/unsubscribe", (c) => {
    const m = (c.req.query("m") ?? "").replace(/[^0-9a-f-]/g, "");
    const s = (c.req.query("s") ?? "").replace(/[^0-9a-f]/g, "");
    // Mail scanners open links, so the GET only asks; the POST does it.
    return c.html(unsubscribePage("Stop CreditPay waitlist emails?", { m, s }));
  });

  app.post("/waitlist/unsubscribe", async (c) => {
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
    const m = String(c.req.query("m") ?? form.m ?? "");
    const s = String(c.req.query("s") ?? form.s ?? "");
    const ok = await unsubscribeEmail(deps, m, s);
    return c.html(
      unsubscribePage(ok ? "You're unsubscribed. We won't email you about the waitlist again." : "That link is not valid."),
      ok ? 200 : 400,
    );
  });

  /* ---------------- Signed-in member ---------------- */

  const member = async (c: Context<AppEnv>) => memberForToken(deps, bearer(c), c.get("deviceKey"));

  app.get("/waitlist/me", async (c) => c.json({ data: await memberView(deps, await member(c)) }));

  app.get("/waitlist/me/leaderboard", async (c) => c.json({ data: await leaderboard(deps, await member(c)) }));

  app.post("/waitlist/me/signout", async (c) => {
    await signOut(deps, bearer(c));
    return c.json({ data: { ok: true } });
  });

  app.post("/waitlist/me/preferences", valid(preferencesSchema), async (c) =>
    c.json({ data: await updatePreferences(deps, await member(c), c.req.valid("json")) }),
  );

  app.post("/waitlist/me/phone/send", async (c) => c.json({ data: await sendPhoneCode(deps, await member(c)) }));

  app.post("/waitlist/me/phone/verify", valid(verifyPhoneSchema), async (c) => {
    return c.json({ data: await verifyPhoneCode(deps, await member(c), c.req.valid("json").code) });
  });

  app.post("/waitlist/me/push", valid(pushSubscriptionSchema), async (c) => {
    const view = await savePushSubscription(deps, await member(c), c.req.valid("json"), c.req.header("user-agent") ?? null);
    return c.json({ data: view });
  });

  app.post("/waitlist/me/passkey/options", async (c) => c.json({ data: await passkeyRegistrationOptions(deps, await member(c)) }));

  app.post("/waitlist/me/passkey", valid(passkeyResponse), async (c) => {
    const { response } = c.req.valid("json");
    return c.json({ data: await registerPasskey(deps, await member(c), response as never, c.req.header("user-agent") ?? null) });
  });

  app.get("/waitlist/me/notifications", async (c) => c.json({ data: await memberNotifications(deps, await member(c)) }));

  app.post("/waitlist/me/push/remove", valid(z.object({ endpoint: z.string().url().max(1000) })), async (c) => {
    await removePushSubscription(deps, await member(c), c.req.valid("json").endpoint);
    return c.json({ data: { ok: true } });
  });

  /* ---------------- Staff ---------------- */

  app.post(
    "/staff/login",
    valid(z.object({ email: z.string().trim().toLowerCase().email().max(254), password: z.string().min(1).max(200) })),
    async (c) => {
      const { email, password } = c.req.valid("json");
      return c.json({ data: await staffLogin(deps, email, password) });
    },
  );

  app.post("/staff/logout", async (c) => {
    await staffLogout(deps, bearer(c));
    return c.json({ data: { ok: true } });
  });

  const staff = (permission: Permission): MiddlewareHandler<AppEnv> => async (c, next) => {
    const found = await staffForToken(deps, bearer(c));
    if (!found) throw new DomainError("UNAUTHENTICATED", "Please sign in again");
    if (!hasPermission([found.role as Role], permission)) throw new DomainError("FORBIDDEN", "You don't have access to this");
    c.set("staff", found);
    await next();
  };

  app.get("/staff/me", staff("waitlist.read"), (c) => c.json({ data: c.get("staff") }));

  app.get("/admin/waitlist/summary", staff("waitlist.read"), async (c) => c.json({ data: await waitlistSummary(deps) }));

  app.get("/admin/waitlist/export.csv", staff("waitlist.read"), async (c) => {
    const date = new Date().toISOString().slice(0, 10);
    const csv = await waitlistCsv(deps);
    // Every export of personal data is on record: who, when, how many rows.
    const rows = csv.split(/\r?\n/).filter(Boolean).length - 1;
    await logActivity(deps, c.get("staff"), "export", { details: { rows: Math.max(0, rows) }, ip: requestMeta(c).ip });
    c.header("content-type", "text/csv; charset=utf-8");
    c.header("content-disposition", `attachment; filename="creditpay-waitlist-${date}.csv"`);
    return c.body(`﻿${csv}`);
  });

  app.get("/admin/waitlist/activity", staff("waitlist.read"), async (c) => c.json({ data: await listActivity(deps) }));

  app.get("/admin/waitlist/campaigns/preview", staff("waitlist.notify"), async (c) => {
    const parsed = createCampaignSchema.safeParse({
      template: c.req.query("template"),
      launchAt: c.req.query("launchAt") || undefined,
      title: c.req.query("title"),
      body: c.req.query("body"),
    });
    if (!parsed.success) throw new DomainError("VALIDATION_FAILED", parsed.error.issues[0]?.message ?? "Check the message");
    const { template, launchAt, title, body } = parsed.data;
    const custom = template === "custom" ? { title: title!, body: body! } : undefined;
    return c.json({ data: await previewCampaign(deps, template, launchAt ?? new Date(), custom) });
  });

  app.get("/admin/waitlist/campaigns", staff("waitlist.read"), async (c) => c.json({ data: await listCampaigns(deps) }));

  app.post("/admin/waitlist/campaigns", staff("waitlist.notify"), valid(createCampaignSchema), async (c) => {
    const input = c.req.valid("json");
    const created = await createCampaign(deps, input, c.get("staff").id);
    await logActivity(deps, c.get("staff"), "campaign.create", {
      target: created?.id,
      details: {
        template: input.template,
        audience: input.audience,
        sendAt: created?.sendAt.toISOString(),
        launchAt: input.launchAt?.toISOString(),
        ...(input.template === "custom" ? { title: input.title } : {}),
      },
      ip: requestMeta(c).ip,
    });
    return c.json({ data: created }, 201);
  });

  // Everyone, newest first, a page at a time; or, with q, the members that match.
  app.get("/admin/waitlist/members", staff("waitlist.read"), async (c) => {
    const page = Math.max(1, Math.min(10_000, Number(c.req.query("page")) || 1));
    return c.json({ data: await findMembers(deps, c.req.query("q") ?? "", page) });
  });

  app.post(
    "/admin/waitlist/members/:id/release-device",
    staff("waitlist.devices"),
    valid(z.object({ reason: z.enum(RELEASE_REASONS), note: z.string().trim().max(300).default("") })),
    async (c) => {
      const { reason, note } = c.req.valid("json");
      await releaseDevice(deps, c.req.param("id"));
      await logActivity(deps, c.get("staff"), "device.release", { target: c.req.param("id"), details: { reason, note }, ip: requestMeta(c).ip });
      return c.json({ data: { ok: true } });
    },
  );

  // A one-time sign-in link support sends the member (on WhatsApp, to the number on the account) after a
  // phone is released, since there's no email to carry it. It opens the account on the next free phone.
  app.post("/admin/waitlist/members/:id/sign-in-link", staff("waitlist.devices"), async (c) => {
    const id = c.req.param("id");
    const [found] = UUID_PATTERN.test(id)
      ? await deps.db.select().from(waitlistMembers).where(eq(waitlistMembers.id, id)).limit(1)
      : [];
    if (!found) throw new DomainError("NOT_FOUND", "Member not found");
    if (found.deviceKey) throw new DomainError("INVALID_TRANSITION", "Release their old phone first");
    const link = await signInLink(deps, found);
    await logActivity(deps, c.get("staff"), "signin_link.create", { target: id, ip: requestMeta(c).ip });
    return c.json({ data: { link, phone: found.phone, firstName: found.fullName.split(" ")[0] } });
  });

  app.post("/admin/waitlist/campaigns/:id/cancel", staff("waitlist.notify"), async (c) => {
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new DomainError("NOT_FOUND", "Campaign not found");
    const cancelled = await cancelCampaign(deps, id);
    await logActivity(deps, c.get("staff"), "campaign.cancel", { target: id, ip: requestMeta(c).ip });
    return c.json({ data: cancelled });
  });

  return app;
}

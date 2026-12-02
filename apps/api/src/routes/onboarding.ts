import type { Context, Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import {
  completeOnboardingSchema,
  startOnboardingSchema,
  verifyIdentitySchema,
  verifyOtpSchema,
} from "@creditpay/shared";
import type { AppDependencies } from "../config";
import type { AppEnv } from "../http";
import { clientMeta } from "../middleware/auth";
import {
  completeOnboarding,
  getOnboarding,
  resendOtp,
  startOnboarding,
  verifyIdentity,
  verifyOtp,
} from "../services/onboarding";

/** The sign-up token. It is not a session: it only opens these routes. */
function signupToken(c: Context): string {
  const header = c.req.header("authorization") ?? "";
  return header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
}

export function registerOnboardingRoutes(app: Hono<AppEnv>, deps: AppDependencies): void {
  app.post("/onboarding", zValidator("json", startOnboardingSchema), async (c) => {
    return c.json({ data: await startOnboarding(deps, c.req.valid("json"), clientMeta(c).ip) }, 201);
  });

  app.get("/onboarding", async (c) => c.json({ data: await getOnboarding(deps, signupToken(c)) }));

  app.post("/onboarding/identity", zValidator("json", verifyIdentitySchema), async (c) => {
    return c.json({ data: await verifyIdentity(deps, signupToken(c), c.req.valid("json")) });
  });

  app.post("/onboarding/otp/resend", async (c) => {
    return c.json({ data: await resendOtp(deps, signupToken(c)) });
  });

  app.post("/onboarding/otp/verify", zValidator("json", verifyOtpSchema), async (c) => {
    return c.json({ data: await verifyOtp(deps, signupToken(c), c.req.valid("json").code) });
  });

  app.post("/onboarding/complete", zValidator("json", completeOnboardingSchema), async (c) => {
    const result = await completeOnboarding(deps, signupToken(c), c.req.valid("json"), clientMeta(c));
    return c.json({ data: result }, 201);
  });
}

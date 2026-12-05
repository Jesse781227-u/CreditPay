import type { Hono, MiddlewareHandler } from "hono";
import { zValidator } from "@hono/zod-validator";
import { loginSchema, registerSchema } from "@creditpay/shared";
import type { AppDependencies } from "../config";
import type { AppEnv } from "../http";
import { clientMeta } from "../middleware/auth";
import { login, register, revokeSession, verifyPhone } from "../services/auth";

export function registerAuthRoutes(
  app: Hono<AppEnv>,
  deps: AppDependencies,
  auth: MiddlewareHandler<AppEnv>,
): void {
  app.post("/auth/register", zValidator("json", registerSchema), async (c) => {
    const result = await register(deps.db, deps.config, c.req.valid("json"), clientMeta(c));
    return c.json({ data: result }, 201);
  });

  app.post("/auth/login", zValidator("json", loginSchema), async (c) => {
    const result = await login(deps.db, deps.config, c.req.valid("json"), clientMeta(c));
    return c.json({ data: result });
  });

  app.post("/auth/logout", auth, async (c) => {
    const header = c.req.header("authorization") ?? "";
    const token = header.replace(/^bearer\s+/i, "").trim();
    await revokeSession(deps.db, token);
    return c.json({ data: { ok: true } });
  });

  /**
   * Phone verification. In production this endpoint will take a Termii-issued OTP and a
   * single-use challenge id; the stub exists so onboarding can be exercised end to end.
   */
  app.post("/auth/verify-phone", auth, async (c) => {
    const user = c.get("user");
    await verifyPhone(deps.db, user.id);
    return c.json({ data: { status: "ACTIVE" } });
  });
}

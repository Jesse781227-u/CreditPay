import type { Hono, MiddlewareHandler } from "hono";
import { zValidator } from "@hono/zod-validator";
import { loginSchema } from "@creditpay/shared";
import type { AppDependencies } from "../config";
import type { AppEnv } from "../http";
import { clientMeta } from "../middleware/auth";
import { login, revokeSession } from "../services/auth";

export function registerAuthRoutes(
  app: Hono<AppEnv>,
  deps: AppDependencies,
  auth: MiddlewareHandler<AppEnv>,
): void {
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
}

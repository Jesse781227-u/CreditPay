import { Hono } from "hono";
import { cors } from "hono/cors";
import type { AppDependencies } from "./config";
import type { AppEnv } from "./http";
import { makeRequireAuth } from "./middleware/auth";
import { errorHandler, requestIdMiddleware } from "./middleware/errors";
import { registerAdminRoutes } from "./routes/admin";
import { registerAuthRoutes } from "./routes/auth";
import { registerCustomerRoutes } from "./routes/customer";
import { registerDirectoryRoutes } from "./routes/directory";
import { registerInternalRoutes } from "./routes/internal";
import { registerOnboardingRoutes } from "./routes/onboarding";
import { registerVendorRoutes } from "./routes/vendor";
import { registerWebhookRoutes } from "./routes/webhooks";

/**
 * Build the HTTP surface. Dependencies are injected so tests exercise the same routes,
 * services and SQL as production against an in-process Postgres (PGlite).
 */
export function buildApp(deps: AppDependencies): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.onError(errorHandler);
  app.use("*", requestIdMiddleware);

  if (deps.config.environment === "local") {
    // Vite dev servers run on different ports. Production serves apps from the same
    // origin (Workers static assets), so no wildcard CORS is configured there.
    app.use(
      "/api/*",
      cors({
        origin: (origin) =>
          /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin) ? origin : "",
        allowHeaders: ["Authorization", "Content-Type", "X-Request-Id"],
        allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        maxAge: 600,
      }),
    );
  }

  const api = new Hono<AppEnv>();
  api.onError(errorHandler);

  api.get("/health", (c) =>
    c.json({
      data: {
        status: "ok",
        environment: deps.config.environment,
        payments: deps.payments.name,
        identity: deps.identity.name,
      },
    }),
  );

  const auth = makeRequireAuth(deps);
  registerAuthRoutes(api, deps, auth);
  registerOnboardingRoutes(api, deps);
  registerCustomerRoutes(api, deps, auth);
  registerVendorRoutes(api, deps, auth);
  registerAdminRoutes(api, deps, auth);
  registerDirectoryRoutes(api, deps, auth);
  registerInternalRoutes(api, deps);
  registerWebhookRoutes(api, deps);

  app.route("/api/v1", api);

  app.notFound((c) => c.json({ error: { code: "NOT_FOUND", message: "Route not found" } }, 404));

  return app;
}

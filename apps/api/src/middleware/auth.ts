import { createMiddleware } from "hono/factory";
import {
  DomainError,
  hasPermission,
  type Permission,
  type Role,
} from "@creditpay/shared";
import type { AppDependencies } from "../config";
import type { AppEnv } from "../http";
import { authenticate } from "../services/auth";

export function makeRequireAuth(deps: AppDependencies) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const header = c.req.header("authorization") ?? "";
    const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
    if (!token) throw new DomainError("UNAUTHENTICATED", "Authentication required");
    const user = await authenticate(deps.db, token);
    if (!user) throw new DomainError("UNAUTHENTICATED", "Session is invalid or expired");
    c.set("user", user);
    await next();
  });
}

export function requirePermission(permission: Permission) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user");
    if (!user || !hasPermission(user.roles, permission)) {
      throw new DomainError("FORBIDDEN", "You do not have permission to perform this action");
    }
    await next();
  });
}

export function requireRole(role: Role) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user");
    if (!user || !user.roles.includes(role)) {
      throw new DomainError("FORBIDDEN", "This operation requires a higher privilege level");
    }
    await next();
  });
}

export function clientMeta(c: {
  req: { header: (name: string) => string | undefined };
}): { ip: string | null; userAgent: string | null } {
  const ip =
    c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const userAgent = c.req.header("user-agent") ?? null;
  return { ip, userAgent };
}

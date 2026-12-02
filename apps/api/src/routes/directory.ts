import type { Hono, MiddlewareHandler } from "hono";
import { zValidator } from "@hono/zod-validator";
import { and, eq } from "drizzle-orm";
import { vendors } from "@creditpay/database";
import { DomainError, nearbyVendorsSchema } from "@creditpay/shared";
import type { AppDependencies } from "../config";
import type { AppEnv } from "../http";
import {
  getVendorById,
  nearbyVendors,
  publicVendorDirectory,
  toVendorView,
} from "../services/vendors";

/** Public directory entry: no settlement information, ever. */
async function publicVendor(db: AppDependencies["db"], id: string) {
  const [row] = await db
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, id), eq(vendors.status, "ACTIVE")))
    .limit(1);
  const fallback =
    row ??
    (
      await db
        .select()
        .from(vendors)
        .where(and(eq(vendors.id, id), eq(vendors.status, "APPROVED")))
        .limit(1)
    )[0];
  if (!fallback) throw new DomainError("NOT_FOUND", "Store not found");
  const view = await toVendorView(db, fallback);
  const { bankAccount: _bankAccount, ...publicView } = view;
  return publicView;
}

export function registerDirectoryRoutes(
  app: Hono<AppEnv>,
  deps: AppDependencies,
  _auth: MiddlewareHandler<AppEnv>,
): void {
  app.get("/vendors", async (c) => {
    const limit = Math.min(Number(c.req.query("limit") ?? 20), 50);
    const offset = Math.max(Number(c.req.query("offset") ?? 0), 0);
    const category = c.req.query("category");
    const search = c.req.query("search");
    const result = await publicVendorDirectory(deps.db, {
      limit,
      offset,
      ...(category ? { category } : {}),
      ...(search ? { search } : {}),
    });
    return c.json({ data: result.items, meta: { total: result.total, limit, offset } });
  });

  app.get("/vendors/nearby", zValidator("query", nearbyVendorsSchema), async (c) => {
    const query = c.req.valid("query");
    const rows = await nearbyVendors(deps.db, query);
    return c.json({
      data: rows.map((row) => {
        const { bankAccount: _bankAccount, ...publicRow } = row;
        return publicRow;
      }),
    });
  });

  app.get("/vendors/:id", async (c) => {
    return c.json({ data: await publicVendor(deps.db, c.req.param("id")) });
  });

  app.get("/vendors/:id/directions", async (c) => {
    const vendor = await getVendorById(deps.db, c.req.param("id"));
    const { latitude, longitude } = vendor;
    return c.json({
      data: {
        latitude,
        longitude,
        googleMapsUrl: `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`,
        appleMapsUrl: `https://maps.apple.com/?daddr=${latitude},${longitude}`,
      },
    });
  });
}

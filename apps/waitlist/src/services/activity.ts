import { desc } from "drizzle-orm";
import type { Deps } from "../config";
import { staffActivity } from "../db/schema";

export type StaffAction = "export" | "campaign.create" | "campaign.cancel" | "device.release" | "signin_link.create";

export interface Actor {
  id: string;
  email: string;
}

/** Records one staff action. Written before the response goes back, so nothing sensitive happens unlogged. */
export async function logActivity(
  deps: Deps,
  actor: Actor,
  action: StaffAction,
  entry: { target?: string | null; details?: Record<string, unknown>; ip?: string | null } = {},
): Promise<void> {
  await deps.db.insert(staffActivity).values({
    staffId: actor.id,
    staffEmail: actor.email,
    action,
    target: entry.target ?? null,
    details: entry.details ? JSON.stringify(entry.details) : null,
    ip: entry.ip ?? null,
    createdAt: deps.clock?.() ?? new Date(),
  });
}

export async function listActivity(deps: Deps, limit = 100) {
  const rows = await deps.db.select().from(staffActivity).orderBy(desc(staffActivity.createdAt)).limit(limit);
  return rows.map((row) => ({
    id: row.id,
    staffEmail: row.staffEmail,
    action: row.action,
    target: row.target,
    details: row.details ? (JSON.parse(row.details) as Record<string, unknown>) : null,
    at: row.createdAt.toISOString(),
  }));
}

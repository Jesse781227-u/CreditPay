import { and, eq, gt } from "drizzle-orm";
import { DomainError, ROLES, type Role } from "@creditpay/shared";
import { randomToken } from "@creditpay/shared";
import type { Deps } from "../config";
import { staffSessions, staffUsers } from "../db/schema";
import { hashPassword, sha256Hex, verifyPassword } from "../lib/crypto";
import { now } from "./waitlist";

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_FAILED_LOGINS = 5;
const LOCK_MS = 15 * 60 * 1000;

export const STAFF_ROLES = ["super_admin", "operations_admin", "customer_support"] as const satisfies readonly Role[];

export interface StaffView {
  id: string;
  email: string;
  name: string;
  role: string;
}

/** Same answer for an unknown email and a wrong password, so logins can't probe for staff. */
export async function staffLogin(deps: Deps, email: string, password: string): Promise<{ token: string; staff: StaffView }> {
  const at = now(deps);
  const [staff] = await deps.db.select().from(staffUsers).where(eq(staffUsers.email, email)).limit(1);
  if (!staff) {
    await hashPassword(password); // spend the same time as a real check
    throw new DomainError("UNAUTHENTICATED", "Invalid login details");
  }
  if (staff.lockedUntil && staff.lockedUntil.getTime() > at.getTime()) {
    throw new DomainError("FORBIDDEN", "Too many attempts. Try again in 15 minutes.");
  }
  if (!(await verifyPassword(password, staff.passwordHash))) {
    const attempts = staff.failedLoginAttempts + 1;
    await deps.db
      .update(staffUsers)
      .set({ failedLoginAttempts: attempts, lockedUntil: attempts >= MAX_FAILED_LOGINS ? new Date(at.getTime() + LOCK_MS) : null })
      .where(eq(staffUsers.id, staff.id));
    throw new DomainError("UNAUTHENTICATED", "Invalid login details");
  }
  const token = randomToken(32);
  await deps.db.batch([
    deps.db.update(staffUsers).set({ failedLoginAttempts: 0, lockedUntil: null }).where(eq(staffUsers.id, staff.id)),
    deps.db.insert(staffSessions).values({
      staffId: staff.id,
      tokenHash: await sha256Hex(token),
      createdAt: at,
      expiresAt: new Date(at.getTime() + SESSION_TTL_MS),
    }),
  ]);
  return { token, staff: { id: staff.id, email: staff.email, name: staff.name, role: staff.role } };
}

export async function staffForToken(deps: Deps, token: string): Promise<StaffView | null> {
  if (!token) return null;
  const [row] = await deps.db
    .select({ id: staffUsers.id, email: staffUsers.email, name: staffUsers.name, role: staffUsers.role })
    .from(staffSessions)
    .innerJoin(staffUsers, eq(staffSessions.staffId, staffUsers.id))
    .where(and(eq(staffSessions.tokenHash, await sha256Hex(token)), gt(staffSessions.expiresAt, now(deps))))
    .limit(1);
  return row && (ROLES as readonly string[]).includes(row.role) ? row : null;
}

export async function staffLogout(deps: Deps, token: string): Promise<void> {
  if (token) await deps.db.delete(staffSessions).where(eq(staffSessions.tokenHash, await sha256Hex(token)));
}

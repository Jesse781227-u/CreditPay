import { eq, sql } from "drizzle-orm";
import type { Database, DbLike } from "@creditpay/database";
import {
  sessions,
  userProfiles,
  users,
  vendorUsers,
} from "@creditpay/database";
import {
  DomainError,
  randomToken,
  type LoginInput,
} from "@creditpay/shared";
import type { AppConfig, AuthUser } from "../config";
import { sha256Hex, verifyPassword } from "../lib/crypto";
import { rolesForUser } from "./vendors";

export interface AuthResult {
  token: string;
  expiresAt: Date;
  user: {
    id: string;
    reference: string;
    loginId: string | null;
    email: string;
    phone: string;
    status: string;
    firstName: string;
    lastName: string;
    roles: string[];
  };
}

export async function issueSession(
  db: DbLike,
  userId: string,
  config: AppConfig,
  meta: { ip?: string | null; userAgent?: string | null },
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + config.sessionTtlHours * 60 * 60 * 1000);
  await db.insert(sessions).values({
    userId,
    tokenHash,
    expiresAt,
    ip: meta.ip ?? null,
    userAgent: meta.userAgent ?? null,
  });
  return { token, expiresAt };
}

export async function login(
  db: Database,
  config: AppConfig,
  input: LoginInput,
  meta: { ip?: string | null; userAgent?: string | null } = {},
): Promise<AuthResult> {
  const [user] = await db.select().from(users).where(
      "email" in input
        ? eq(users.email, input.email)
        : sql`lower(${users.loginId}) = ${input.userId.toLowerCase()}`,
    ).limit(1);
  // Constant-ish response: never reveal whether the account exists.
  if (!user) throw new DomainError("UNAUTHENTICATED", "Invalid login details");
  if (user.status === "SUSPENDED" || user.status === "CLOSED") {
    throw new DomainError("FORBIDDEN", "This account is not available");
  }
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw new DomainError("FORBIDDEN", "Account is temporarily locked");
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    const attempts = user.failedLoginAttempts + 1;
    await db
      .update(users)
      .set({
        failedLoginAttempts: attempts,
        lockedUntil: attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));
    throw new DomainError("UNAUTHENTICATED", "Invalid login details");
  }

  const [profile] = await db
    .select({ firstName: userProfiles.firstName, lastName: userProfiles.lastName })
    .from(userProfiles)
    .where(eq(userProfiles.userId, user.id))
    .limit(1);
  const roles = await rolesForUser(db, user.id);

  return db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id));
    const session = await issueSession(tx, user.id, config, meta);
    return {
      token: session.token,
      expiresAt: session.expiresAt,
      user: {
        id: user.id,
        reference: user.reference,
        loginId: user.loginId,
        email: user.email,
        phone: user.phone,
        status: user.status,
        firstName: profile?.firstName ?? "",
        lastName: profile?.lastName ?? "",
        roles,
      },
    };
  });
}

export async function revokeSession(db: DbLike, token: string): Promise<void> {
  const hash = await sha256Hex(token);
  await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.tokenHash, hash));
}

export async function authenticate(db: DbLike, token: string): Promise<AuthUser | null> {
  if (!token) return null;
  const hash = await sha256Hex(token);
  const [row] = await db
    .select({
      session: sessions,
      user: users,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.tokenHash, hash))
    .limit(1);

  if (!row) return null;
  if (row.session.revokedAt) return null;
  if (row.session.expiresAt.getTime() <= Date.now()) return null;
  if (row.user.status === "SUSPENDED" || row.user.status === "CLOSED") return null;

  const [roles, vendor] = await Promise.all([
    rolesForUser(db, row.user.id),
    db
      .select({ vendorId: vendorUsers.vendorId })
      .from(vendorUsers)
      .where(eq(vendorUsers.userId, row.user.id))
      .limit(1),
  ]);

  return {
    id: row.user.id,
    reference: row.user.reference,
    roles,
    email: row.user.email,
    phone: row.user.phone,
    status: row.user.status,
    vendorId: vendor[0]?.vendorId ?? null,
  };
}

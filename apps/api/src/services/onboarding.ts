import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { Database, DbLike } from "@creditpay/database";
import {
  consentRecords,
  identityVerifications,
  onboardingApplications,
  userProfiles,
  users,
} from "@creditpay/database";
import {
  DomainError,
  maskPhone,
  newReference,
  randomToken,
  type CompleteOnboardingInput,
  type StartOnboardingInput,
  type VerifyIdentityInput,
} from "@creditpay/shared";
import type { AppDependencies } from "../config";
import { hashPassword, hmacSha256Hex, randomBytes, sha256Hex, timingSafeEqual } from "../lib/crypto";
import { issueSession, type AuthResult } from "./auth";
import { recordAudit } from "./audit";
import { assignRole } from "./vendors";

const APPLICATION_TTL_MS = 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_RESEND_SECONDS = 30;
const MAX_IDENTITY_ATTEMPTS = 5;
const MAX_OTP_SENDS = 5;
const MAX_OTP_ATTEMPTS = 5;
const MAX_STARTS_PER_PHONE_PER_HOUR = 5;

type Application = typeof onboardingApplications.$inferSelect;
export type OnboardingStep = "identity" | "otp" | "credentials";

export interface OnboardingState {
  step: OnboardingStep;
  maskedPhone: string;
  resendInSeconds: number;
  userId: string | null;
}

function now(deps: AppDependencies): Date {
  return deps.clock?.() ?? new Date();
}

/** A pretend identity check or text message must never open a real account. */
function assertLiveProviders(deps: AppDependencies): void {
  if (deps.config.environment !== "production") return;
  if (deps.identity.name === "mock" || deps.sms.name === "mock") {
    throw new DomainError("INTERNAL", "Sign-up is not available yet");
  }
}

function stateOf(row: Application, at: Date): OnboardingState {
  const waited = row.otpSentAt ? (at.getTime() - row.otpSentAt.getTime()) / 1000 : Infinity;
  return {
    step: row.phoneVerifiedAt ? "credentials" : row.identityVerifiedAt ? "otp" : "identity",
    maskedPhone: maskPhone(row.phone),
    resendInSeconds: Math.max(0, Math.ceil(OTP_RESEND_SECONDS - waited)),
    userId: row.loginId,
  };
}

async function load(db: DbLike, deps: AppDependencies, token: string): Promise<Application> {
  const [row] = token
    ? await db
        .select()
        .from(onboardingApplications)
        .where(
          and(
            eq(onboardingApplications.tokenHash, await sha256Hex(token)),
            isNull(onboardingApplications.completedAt),
            gt(onboardingApplications.expiresAt, now(deps)),
          ),
        )
        .limit(1)
    : [];
  if (!row) throw new DomainError("UNAUTHENTICATED", "This sign-up has expired. Please start again.");
  return row;
}

async function assertContactFree(db: DbLike, email: string, phone: string): Promise<void> {
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(or(eq(users.email, email), eq(users.phone, phone)))
    .limit(1);
  if (existing) throw new DomainError("CONFLICT", "An account with this email or phone number exists");
}

export async function startOnboarding(
  deps: AppDependencies,
  input: StartOnboardingInput,
  ip: string | null,
): Promise<OnboardingState & { token: string }> {
  assertLiveProviders(deps);
  const { db } = deps;
  const at = now(deps);
  await assertContactFree(db, input.email, input.phone);

  const [recent] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(onboardingApplications)
    .where(
      and(
        eq(onboardingApplications.phone, input.phone),
        gt(onboardingApplications.createdAt, new Date(at.getTime() - 60 * 60 * 1000)),
      ),
    );
  if ((recent?.count ?? 0) >= MAX_STARTS_PER_PHONE_PER_HOUR) {
    throw new DomainError("RATE_LIMITED", "Too many attempts for this number. Please try again later.");
  }

  const token = randomToken(32);
  const [row] = await db
    .insert(onboardingApplications)
    .values({
      tokenHash: await sha256Hex(token),
      fullName: input.fullName,
      phone: input.phone,
      email: input.email,
      residentialAddress: input.address,
      consentVersion: input.consentVersion,
      consentAcceptedAt: at,
      ip,
      createdAt: at,
      expiresAt: new Date(at.getTime() + APPLICATION_TTL_MS),
    })
    .returning();
  if (!row) throw new DomainError("INTERNAL", "Sign-up could not be started");
  return { token, ...stateOf(row, at) };
}

export async function getOnboarding(deps: AppDependencies, token: string): Promise<OnboardingState> {
  return stateOf(await load(deps.db, deps, token), now(deps));
}

async function otpHash(deps: AppDependencies, applicationId: string, code: string): Promise<string> {
  return hmacSha256Hex(deps.config.internalServiceSecret, `onboarding-otp:${applicationId}:${code}`);
}

/** Rejection sampling keeps every six-digit code equally likely. */
function sixDigits(): string {
  for (;;) {
    const bytes = randomBytes(4);
    const value = new DataView(bytes.buffer).getUint32(0);
    if (value < 4_294_000_000) return String(value % 1_000_000).padStart(6, "0");
  }
}

async function sendOtp(deps: AppDependencies, row: Application): Promise<Application> {
  const at = now(deps);
  const cutoff = new Date(at.getTime() - OTP_RESEND_SECONDS * 1000);
  const code = sixDigits();

  // One conditional update claims the send, so two taps cannot send two messages.
  const [claimed] = await deps.db
    .update(onboardingApplications)
    .set({
      otpHash: await otpHash(deps, row.id, code),
      otpExpiresAt: new Date(at.getTime() + OTP_TTL_MS),
      otpSentAt: at,
      otpSends: sql`${onboardingApplications.otpSends} + 1`,
      otpAttempts: 0,
    })
    .where(
      and(
        eq(onboardingApplications.id, row.id),
        isNull(onboardingApplications.phoneVerifiedAt),
        sql`${onboardingApplications.otpSends} < ${MAX_OTP_SENDS}`,
        or(
          isNull(onboardingApplications.otpSentAt),
          sql`${onboardingApplications.otpSentAt} <= ${cutoff.toISOString()}::timestamptz`,
        ),
      ),
    )
    .returning();
  if (!claimed) {
    throw new DomainError("RATE_LIMITED", "Please wait before asking for another code", {
      resendInSeconds: stateOf(row, at).resendInSeconds,
    });
  }
  await deps.sms.send({
    to: row.phone,
    message: `Your CreditPay code is ${code}. It expires in 10 minutes. Never share it.`,
  });
  return claimed;
}

export async function verifyIdentity(
  deps: AppDependencies,
  token: string,
  input: VerifyIdentityInput,
): Promise<OnboardingState> {
  assertLiveProviders(deps);
  const row = await load(deps.db, deps, token);
  if (row.identityVerifiedAt) return stateOf(row, now(deps));

  // Each check costs money and reveals whether a number is real, so count before calling.
  const [counted] = await deps.db
    .update(onboardingApplications)
    .set({ identityAttempts: sql`${onboardingApplications.identityAttempts} + 1` })
    .where(
      and(
        eq(onboardingApplications.id, row.id),
        sql`${onboardingApplications.identityAttempts} < ${MAX_IDENTITY_ATTEMPTS}`,
      ),
    )
    .returning({ id: onboardingApplications.id });
  if (!counted) throw new DomainError("RATE_LIMITED", "Too many attempts. Please start again later.");

  const [bvn, nin] = await Promise.all([
    deps.identity.verifyBvn({ bvn: input.bvn, userId: row.id }),
    deps.identity.verifyNin({ nin: input.nin, userId: row.id }),
  ]);
  const fields = [
    ...(bvn.status === "VERIFIED" ? [] : ["bvn"]),
    ...(nin.status === "VERIFIED" ? [] : ["nin"]),
  ];
  if (fields.length > 0) {
    throw new DomainError("VALIDATION_FAILED", "Identity could not be confirmed", { fields });
  }

  const [verified] = await deps.db
    .update(onboardingApplications)
    .set({
      identityProvider: deps.identity.name,
      bvnReference: bvn.providerReference,
      ninReference: nin.providerReference,
      identityVerifiedAt: now(deps),
    })
    .where(eq(onboardingApplications.id, row.id))
    .returning();
  if (!verified) throw new DomainError("INTERNAL", "Sign-up could not be updated");
  // If the message fails here, the customer lands on the OTP screen and can resend.
  return stateOf(await sendOtp(deps, verified).catch(() => verified), now(deps));
}

export async function resendOtp(deps: AppDependencies, token: string): Promise<OnboardingState> {
  const row = await load(deps.db, deps, token);
  if (!row.identityVerifiedAt) throw new DomainError("INVALID_TRANSITION", "Verify your identity first");
  return stateOf(await sendOtp(deps, row), now(deps));
}

async function reserveLoginId(db: DbLike, row: Application): Promise<string> {
  const first = (row.fullName.split(/\s+/)[0] ?? "").normalize("NFD").replace(/[^A-Za-z]/g, "").slice(0, 16);
  const base = first ? first[0]!.toUpperCase() + first.slice(1).toLowerCase() : "User";
  for (let attempt = 0; attempt < 12; attempt += 1) {
    // Widen after a few collisions so common names never run out.
    const digits = sixDigits().slice(0, attempt < 6 ? 4 : 6);
    const candidate = `${base}${digits}`;
    const [taken] = await db
      .select({ id: onboardingApplications.id })
      .from(onboardingApplications)
      .where(sql`lower(${onboardingApplications.loginId}) = ${candidate.toLowerCase()}`)
      .limit(1);
    if (!taken) return candidate;
  }
  throw new DomainError("INTERNAL", "A User ID could not be created. Please try again.");
}

export async function verifyOtp(deps: AppDependencies, token: string, code: string): Promise<OnboardingState> {
  const row = await load(deps.db, deps, token);
  const at = now(deps);
  if (row.phoneVerifiedAt) return stateOf(row, at);
  if (!row.otpHash) throw new DomainError("INVALID_TRANSITION", "Request a code first");

  // Count the attempt atomically before comparing, so parallel guesses cannot exceed the cap.
  const [counted] = await deps.db
    .update(onboardingApplications)
    .set({ otpAttempts: sql`${onboardingApplications.otpAttempts} + 1` })
    .where(
      and(
        eq(onboardingApplications.id, row.id),
        sql`${onboardingApplications.otpAttempts} < ${MAX_OTP_ATTEMPTS}`,
        gt(onboardingApplications.otpExpiresAt, at),
      ),
    )
    .returning({ otpHash: onboardingApplications.otpHash });
  const matches =
    counted?.otpHash != null && timingSafeEqual(counted.otpHash, await otpHash(deps, row.id, code));
  if (!matches) throw new DomainError("VALIDATION_FAILED", "Incorrect or expired code", { fields: ["code"] });

  const [verified] = await deps.db
    .update(onboardingApplications)
    .set({ phoneVerifiedAt: at, otpHash: null, loginId: await reserveLoginId(deps.db, row) })
    .where(eq(onboardingApplications.id, row.id))
    .returning();
  if (!verified) throw new DomainError("INTERNAL", "Sign-up could not be updated");
  return stateOf(verified, at);
}

export async function completeOnboarding(
  deps: AppDependencies,
  token: string,
  input: CompleteOnboardingInput,
  meta: { ip: string | null; userAgent: string | null },
): Promise<AuthResult> {
  assertLiveProviders(deps);
  const db: Database = deps.db;
  const pre = await load(db, deps, token);
  if (!pre.identityVerifiedAt || !pre.phoneVerifiedAt || !pre.loginId) {
    throw new DomainError("INVALID_TRANSITION", "Finish the earlier steps first");
  }
  const loginId = pre.loginId;
  const [passwordHash, pinHash] = await Promise.all([hashPassword(input.password), hashPassword(input.pin)]);

  return db.transaction(async (tx) => {
    const at = now(deps);
    const [row] = await tx
      .update(onboardingApplications)
      .set({ completedAt: at })
      .where(and(eq(onboardingApplications.id, pre.id), isNull(onboardingApplications.completedAt)))
      .returning();
    if (!row) throw new DomainError("CONFLICT", "This sign-up is already complete");
    await assertContactFree(tx, row.email, row.phone);

    const [user] = await tx
      .insert(users)
      .values({
        reference: newReference("CUS"),
        loginId,
        email: row.email,
        phone: row.phone,
        passwordHash,
        pinHash,
        status: "ACTIVE",
        phoneVerifiedAt: row.phoneVerifiedAt,
      })
      .returning();
    if (!user) throw new DomainError("INTERNAL", "Account could not be created");

    const [firstName = row.fullName, ...rest] = row.fullName.split(/\s+/);
    const lastName = rest.join(" ");
    await tx
      .insert(userProfiles)
      .values({ userId: user.id, firstName, lastName, residentialAddress: row.residentialAddress });
    await tx.insert(consentRecords).values({
      userId: user.id,
      consentType: "terms_and_data_processing",
      consentVersion: row.consentVersion,
      acceptedAt: row.consentAcceptedAt,
      ip: row.ip,
    });
    await tx.insert(identityVerifications).values(
      (["BVN", "NIN"] as const).map((type) => ({
        userId: user.id,
        provider: row.identityProvider ?? "unknown",
        verificationType: type,
        providerReference: type === "BVN" ? row.bvnReference : row.ninReference,
        status: "VERIFIED" as const,
        verifiedAt: row.identityVerifiedAt,
      })),
    );
    await assignRole(tx, user.id, "customer");
    await recordAudit(tx, {
      actorId: user.id,
      actorRole: "customer",
      ip: meta.ip,
      userAgent: meta.userAgent,
      action: "customer.onboarded",
      resourceType: "user",
      resourceId: user.id,
    });

    const session = await issueSession(tx, user.id, deps.config, meta);
    return {
      token: session.token,
      expiresAt: session.expiresAt,
      user: {
        id: user.id,
        reference: user.reference,
        loginId,
        email: user.email,
        phone: user.phone,
        status: user.status,
        firstName,
        lastName,
        roles: ["customer"],
      },
    };
  });
}

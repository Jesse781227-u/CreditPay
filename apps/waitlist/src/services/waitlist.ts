import { and, count, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import {
  crockford,
  DomainError,
  PLACES_PER_INVITE,
  maskPhone,
  protectEmail,
  randomToken,
  type JoinWaitlistInput,
} from "@creditpay/shared";
import type { Deps } from "../config";
import { chunks } from "../db/client";
import { memberPasskeys, pushSubscriptions, waitlistMembers, waitlistSessions } from "../db/schema";
import { hmacSha256Hex, randomBytes, sha256Hex, timingSafeEqual } from "../lib/crypto";
import { deviceLabel } from "../lib/device";
import { notifyReferrerOfJoin } from "./inbox";
import { signInEmail, welcomeEmail, type Recipient } from "./messages";

export type Member = typeof waitlistMembers.$inferSelect;

const SESSION_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const LINK_TTL_SECONDS = 7 * 24 * 60 * 60;
const LINK_COOLDOWN_MS = 60 * 1000;
const MAX_LINK_SENDS = 10;
const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_RESEND_SECONDS = 30;
const MAX_OTP_SENDS = 5;
const MAX_OTP_ATTEMPTS = 5;
/** Mobile carriers put many people behind one address, so this only stops scripted floods. */
const MAX_JOINS_PER_IP_PER_HOUR = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  /** The signing key this request proved it holds (lib/device.ts), or null. */
  deviceKey: string | null;
  geo: { country: string | null; region: string | null; city: string | null };
}

/** The User ID members see, e.g. CP-7Q4K-2M. */
export function userId(publicId: string | null | undefined): string {
  return publicId ?? "";
}

/** Random, so IDs can't be counted or guessed. No 0/O, 1/I/L or U, which get misread. */
const ID_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
function newPublicId(): string {
  const chars = [...randomBytes(6)].map((byte) => ID_ALPHABET[byte % ID_ALPHABET.length]).join("");
  return `CP-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/**
 * Place in line. Everyone starts at the place they joined; each friend who joins with their code
 * moves them PLACES_PER_INVITE places forward. Ties go to whoever joined first.
 */
export async function linePosition(deps: Deps, memberId: string): Promise<{ position: number; members: number }> {
  const [row] = await deps.db.all<{ position: number; members: number }>(sql`
    with invites as (
      select referred_by_id as id, count(*) as n from waitlist_members
      where referred_by_id is not null group by referred_by_id
    ),
    line as (
      select m.id, row_number() over (order by m.member_no - coalesce(i.n, 0) * ${PLACES_PER_INVITE}, m.member_no) as position
      from waitlist_members m left join invites i on i.id = m.id
    )
    select position, (select count(*) from waitlist_members) as members from line where id = ${memberId}`);
  return { position: Number(row?.position ?? 0), members: Number(row?.members ?? 0) };
}

export interface MemberView {
  userId: string;
  /** Place in line, 1 = front. */
  position: number;
  /** Everyone on the list. */
  members: number;
  placesPerInvite: number;
  firstName: string;
  maskedEmail: string;
  maskedPhone: string;
  state: string;
  city: string;
  area: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  referralCode: string;
  referralLink: string;
  /** Friends who joined with this member's code. Each one moved them up the line. */
  referrals: { joined: number };
  pushDevices: number;
  /** Passkeys saved for fingerprint/face sign-in. 0 = not turned on. */
  passkeys: number;
  marketingOptIn: boolean;
  /** Phone codes cannot be sent until a live SMS provider is configured. */
  phoneVerificationAvailable: boolean;
  resendInSeconds: number;
  joinedAt: string;
}

export function now(deps: Deps): Date {
  return deps.clock?.() ?? new Date();
}

export function firstName(member: Pick<Member, "fullName">): string {
  return member.fullName.split(" ")[0] ?? member.fullName;
}

export function referralLink(deps: Deps, code: string): string {
  return `${deps.config.publicUrl}/?ref=${code}`;
}

function smsLive(deps: Deps): boolean {
  return deps.config.environment === "local" || deps.sms.name !== "mock";
}

/** Whether emails really go out. Locally they are printed instead, which counts. */
export function emailLive(deps: Deps): boolean {
  return deps.config.environment === "local" || deps.email.name !== "mock";
}

/** Sign-in links only work by email, so without a real provider they can't be offered. */
function assertLiveEmail(deps: Deps): void {
  if (!emailLive(deps)) {
    throw new DomainError("INTERNAL", "The waitlist is not open yet");
  }
}

export function toRecipient(deps: Deps, member: Member): Recipient {
  return {
    firstName: firstName(member),
    email: member.email,
    emailVerified: Boolean(member.emailVerifiedAt),
    phoneVerified: Boolean(member.phoneVerifiedAt),
    referralLink: referralLink(deps, member.referralCode),
  };
}

/* ------------------------------------------------------------------ *
 * Signed links. Stateless, so a campaign to the whole list needs no per-member write.
 * The email address is part of the signature, so changing it voids older links.
 * ------------------------------------------------------------------ */

async function linkSignature(deps: Deps, memberId: string, email: string, expires: number) {
  const mac = await hmacSha256Hex(deps.config.secret, `waitlist-link:${memberId}:${email}:${expires}`);
  return mac.slice(0, 40);
}

export async function signInLink(deps: Deps, member: Pick<Member, "id" | "email">): Promise<string> {
  const expires = Math.floor(now(deps).getTime() / 1000) + LINK_TTL_SECONDS;
  const token = `${member.id}.${expires}.${await linkSignature(deps, member.id, member.email, expires)}`;
  return `${deps.config.publicUrl}/app?link=${encodeURIComponent(token)}`;
}

async function unsubscribeSignature(deps: Deps, memberId: string): Promise<string> {
  return (await hmacSha256Hex(deps.config.secret, `waitlist-unsubscribe:${memberId}`)).slice(0, 32);
}

export async function unsubscribeLink(deps: Deps, memberId: string): Promise<string> {
  return `${deps.config.publicUrl}/api/v1/waitlist/unsubscribe?m=${memberId}&s=${await unsubscribeSignature(deps, memberId)}`;
}

/* ------------------------------------------------------------------ *
 * Sessions
 * ------------------------------------------------------------------ */

export async function issueSession(deps: Deps, memberId: string): Promise<string> {
  const token = randomToken(32);
  const at = now(deps);
  await deps.db.insert(waitlistSessions).values({
    memberId,
    tokenHash: await sha256Hex(token),
    createdAt: at,
    expiresAt: new Date(at.getTime() + SESSION_TTL_MS),
  });
  return token;
}

export const OTHER_DEVICE_MESSAGE =
  "This CreditPay account is registered to another phone. Open CreditPay there, or contact support to move it.";
const DEVICE_TAKEN_MESSAGE = "This phone already has a CreditPay waitlist account. Each phone can hold one account.";
const NO_DEVICE_MESSAGE = "We couldn't confirm this device. Reload the page and try again.";

/** A session only works on the phone the account is registered to. */
export async function memberForToken(deps: Deps, token: string, deviceKey: string | null): Promise<Member> {
  const member = await sessionMember(deps, token);
  if (!deviceKey || member.deviceKey !== deviceKey) throw new DomainError("FORBIDDEN", OTHER_DEVICE_MESSAGE, { reason: "other_device" });
  return member;
}

async function sessionMember(deps: Deps, token: string): Promise<Member> {
  const [row] = token
    ? await deps.db
        .select({ member: waitlistMembers })
        .from(waitlistSessions)
        .innerJoin(waitlistMembers, eq(waitlistSessions.memberId, waitlistMembers.id))
        .where(and(eq(waitlistSessions.tokenHash, await sha256Hex(token)), gt(waitlistSessions.expiresAt, now(deps))))
        .limit(1)
    : [];
  if (!row) throw new DomainError("UNAUTHENTICATED", "Please sign in again");
  return row.member;
}

export async function signOut(deps: Deps, token: string): Promise<void> {
  if (!token) return;
  await deps.db.delete(waitlistSessions).where(eq(waitlistSessions.tokenHash, await sha256Hex(token)));
}

/* ------------------------------------------------------------------ *
 * Reads
 * ------------------------------------------------------------------ */

export async function memberView(deps: Deps, member: Member): Promise<MemberView> {
  const [[referrals], [devices], [passkeys], line] = await Promise.all([
    deps.db
      .select({ joined: count() })
      .from(waitlistMembers)
      .where(eq(waitlistMembers.referredById, member.id)),
    deps.db
      .select({ n: count() })
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.memberId, member.id), isNull(pushSubscriptions.disabledAt))),
    deps.db.select({ n: count() }).from(memberPasskeys).where(eq(memberPasskeys.memberId, member.id)),
    linePosition(deps, member.id),
  ]);
  const waited = member.otpSentAt ? (now(deps).getTime() - member.otpSentAt.getTime()) / 1000 : Infinity;
  return {
    userId: userId(member.publicId),
    position: line.position,
    members: line.members,
    placesPerInvite: PLACES_PER_INVITE,
    firstName: firstName(member),
    maskedEmail: protectEmail(member.email),
    maskedPhone: maskPhone(member.phone),
    state: member.state,
    city: member.city,
    area: member.area,
    emailVerified: Boolean(member.emailVerifiedAt),
    phoneVerified: Boolean(member.phoneVerifiedAt),
    referralCode: member.referralCode,
    referralLink: referralLink(deps, member.referralCode),
    referrals: { joined: Number(referrals?.joined ?? 0) },
    pushDevices: Number(devices?.n ?? 0),
    passkeys: Number(passkeys?.n ?? 0),
    marketingOptIn: member.marketingOptIn,
    phoneVerificationAvailable: smsLive(deps),
    resendInSeconds: Math.max(0, Math.ceil(OTP_RESEND_SECONDS - waited)),
    joinedAt: member.createdAt.toISOString(),
  };
}

/** Public: lets the landing page greet a referred visitor by first name. */
export async function referrerName(deps: Deps, code: string): Promise<string | null> {
  const [row] = await deps.db
    .select({ fullName: waitlistMembers.fullName })
    .from(waitlistMembers)
    .where(eq(waitlistMembers.referralCode, code.toUpperCase()))
    .limit(1);
  return row ? firstName(row) : null;
}

/* ------------------------------------------------------------------ *
 * Joining
 * ------------------------------------------------------------------ */

function newReferralCode(): string {
  return crockford(randomBytes(5)).slice(0, 7);
}

/** D1 reports "UNIQUE constraint failed: waitlist_members.email". */
function uniqueViolation(error: unknown): string | null {
  const text = `${String((error as Error)?.message ?? error)} ${String((error as { cause?: unknown })?.cause ?? "")}`;
  const match = /UNIQUE constraint failed: ([\w.]+)/.exec(text);
  return match?.[1] ?? null;
}

async function sendLinkEmail(deps: Deps, member: Member, kind: "welcome" | "signin"): Promise<boolean> {
  const at = now(deps);
  // One conditional update claims the send, so double taps cannot send two emails.
  const [claimed] = await deps.db
    .update(waitlistMembers)
    .set({ emailLinkSentAt: at, emailLinkSends: sql`${waitlistMembers.emailLinkSends} + 1` })
    .where(
      and(
        eq(waitlistMembers.id, member.id),
        lt(waitlistMembers.emailLinkSends, MAX_LINK_SENDS),
        or(isNull(waitlistMembers.emailLinkSentAt), lt(waitlistMembers.emailLinkSentAt, new Date(at.getTime() - LINK_COOLDOWN_MS))),
      ),
    )
    .returning({ id: waitlistMembers.id });
  if (!claimed) return false;
  const link = await signInLink(deps, member);
  const recipient = toRecipient(deps, member);
  const message =
    kind === "welcome"
      ? welcomeEmail(deps.config.publicUrl, recipient, link, { userId: userId(member.publicId), referralCode: member.referralCode })
      : signInEmail(deps.config.publicUrl, recipient, link);
  const [result] = await deps.email.send([message]);
  if (!result?.ok) {
    console.error(JSON.stringify({ level: "error", message: "waitlist email failed", error: result?.error }));
    return false;
  }
  return true;
}

export async function joinWaitlist(
  deps: Deps,
  input: JoinWaitlistInput,
  meta: RequestMeta,
): Promise<{ token: string; member: MemberView; welcomeEmailSent: boolean }> {
  const at = now(deps);
  if (!meta.deviceKey) throw new DomainError("UNAUTHENTICATED", NO_DEVICE_MESSAGE, { reason: "no_device" });

  const [deviceOwner] = await deps.db
    .select({ id: waitlistMembers.id })
    .from(waitlistMembers)
    .where(eq(waitlistMembers.deviceKey, meta.deviceKey))
    .limit(1);
  if (deviceOwner) throw new DomainError("CONFLICT", DEVICE_TAKEN_MESSAGE, { reason: "device_taken" });

  const [existing] = await deps.db
    .select({ email: waitlistMembers.email, phone: waitlistMembers.phone })
    .from(waitlistMembers)
    .where(or(eq(waitlistMembers.email, input.email), eq(waitlistMembers.phone, input.phone)))
    .limit(1);
  if (existing) {
    const fields = [existing.email === input.email && "email", existing.phone === input.phone && "phone"].filter(Boolean);
    throw new DomainError("CONFLICT", "You're already on the list. Sign in with your email to see your page.", { fields });
  }

  if (meta.ip) {
    const [recent] = await deps.db
      .select({ n: count() })
      .from(waitlistMembers)
      .where(and(eq(waitlistMembers.ip, meta.ip), gt(waitlistMembers.createdAt, new Date(at.getTime() - 60 * 60 * 1000))));
    if (Number(recent?.n ?? 0) >= MAX_JOINS_PER_IP_PER_HOUR) {
      throw new DomainError("RATE_LIMITED", "Too many sign-ups from this network. Please try again later.");
    }
  }

  const [referrer] = input.referralCode
    ? await deps.db
        .select({ id: waitlistMembers.id })
        .from(waitlistMembers)
        .where(eq(waitlistMembers.referralCode, input.referralCode))
        .limit(1)
    : [];
  if (input.referralCode && !referrer) {
    throw new DomainError("VALIDATION_FAILED", "We couldn't find that referral code. Check it, or leave it empty.", {
      fields: ["referralCode"],
    });
  }

  let member: Member | undefined;
  for (let attempt = 0; attempt < 5 && !member; attempt += 1) {
    try {
      [member] = await deps.db
        .insert(waitlistMembers)
        .values({
          referralCode: newReferralCode(),
          publicId: newPublicId(),
          // D1 runs one write at a time, so the next number can't be taken twice. The unique index backs that up.
          memberNo: sql`(select coalesce(max(${waitlistMembers.memberNo}), 0) + 1 from ${waitlistMembers})`,
          referredById: referrer?.id ?? null,
          fullName: input.fullName,
          email: input.email,
          phone: input.phone,
          address: input.address.full,
          state: input.address.state,
          city: input.address.city,
          area: input.address.area,
          salaryRange: input.salaryRange,
          marketingOptIn: input.marketingOptIn,
          marketingOptInAt: input.marketingOptIn ? at : null,
          geoCountry: meta.geo.country,
          geoRegion: meta.geo.region,
          geoCity: meta.geo.city,
          consentVersion: input.consentVersion,
          consentAcceptedAt: at,
          ip: meta.ip,
          deviceKey: meta.deviceKey,
          deviceBoundAt: at,
          deviceAgent: deviceLabel(meta.userAgent),
          createdAt: at,
        })
        .returning();
    } catch (error) {
      const column = uniqueViolation(error);
      if (["waitlist_members.referral_code", "waitlist_members.member_no", "waitlist_members.public_id"].includes(column ?? "")) continue;
      if (column === "waitlist_members.device_key") {
        throw new DomainError("CONFLICT", DEVICE_TAKEN_MESSAGE, { reason: "device_taken" });
      }
      if (column === "waitlist_members.email" || column === "waitlist_members.phone") {
        throw new DomainError("CONFLICT", "You're already on the list. Sign in with your email to see your page.", {
          fields: [column.split(".")[1]],
        });
      }
      throw error;
    }
  }
  if (!member) throw new DomainError("INTERNAL", "Could not join the list. Please try again.");

  const token = await issueSession(deps, member.id);
  // No email check: the phone is the account. The welcome email carries the User ID and invite link.
  const welcomeEmailSent = emailLive(deps) ? await sendLinkEmail(deps, member, "welcome").catch(() => false) : false;
  if (member.referredById) await notifyReferrerOfJoin(deps, member);
  return { token, member: await memberView(deps, member), welcomeEmailSent };
}

/* ------------------------------------------------------------------ *
 * Email verification and sign-in
 * ------------------------------------------------------------------ */

export type RedeemResult =
  | { signedIn: true; token: string; member: MemberView }
  /** The email is confirmed, but this isn't the account's phone, so no session here. */
  | { signedIn: false; emailVerified: true; reason: "other_device" | "device_taken" };

export async function redeemLink(deps: Deps, token: string, deviceKey: string | null, userAgent: string | null = null): Promise<RedeemResult> {
  const [memberId, expiresText, signature] = token.split(".");
  const expires = Number(expiresText);
  const invalid = new DomainError("UNAUTHENTICATED", "This link has expired. Ask for a new one below.");
  if (!memberId || !signature || !Number.isInteger(expires) || !UUID.test(memberId)) throw invalid;
  if (expires * 1000 < now(deps).getTime()) throw invalid;

  const [member] = await deps.db.select().from(waitlistMembers).where(eq(waitlistMembers.id, memberId)).limit(1);
  if (!member || !timingSafeEqual(signature, await linkSignature(deps, member.id, member.email, expires))) throw invalid;

  // Opening the link proves the inbox, wherever it is opened.
  let current = member;
  if (!member.emailVerifiedAt) {
    [current = member] = await deps.db
      .update(waitlistMembers)
      .set({ emailVerifiedAt: now(deps) })
      .where(eq(waitlistMembers.id, member.id))
      .returning();
  }

  if (!deviceKey) return { signedIn: false, emailVerified: true, reason: "other_device" };
  if (current.deviceKey !== deviceKey) {
    // A released account moves to the first phone that signs in, if that phone is free.
    if (current.deviceKey) return { signedIn: false, emailVerified: true, reason: "other_device" };
    const [taken] = await deps.db.select({ id: waitlistMembers.id }).from(waitlistMembers).where(eq(waitlistMembers.deviceKey, deviceKey)).limit(1);
    if (taken) return { signedIn: false, emailVerified: true, reason: "device_taken" };
    const [bound] = await deps.db
      .update(waitlistMembers)
      .set({ deviceKey, deviceBoundAt: now(deps), deviceAgent: deviceLabel(userAgent) })
      .where(and(eq(waitlistMembers.id, current.id), isNull(waitlistMembers.deviceKey)))
      .returning()
      .catch(() => []);
    if (!bound) return { signedIn: false, emailVerified: true, reason: "other_device" };
    current = bound;
  }

  const session = await issueSession(deps, current.id);
  return { signedIn: true, token: session, member: await memberView(deps, current) };
}

/** Staff: free a member's phone slot (lost or changed phone). Their sessions and alerts end with it. */
export async function releaseDevice(deps: Deps, memberId: string): Promise<void> {
  if (!UUID.test(memberId)) throw new DomainError("NOT_FOUND", "Member not found");
  const [released] = await deps.db
    .update(waitlistMembers)
    .set({ deviceKey: null, deviceBoundAt: null, deviceAgent: null })
    .where(eq(waitlistMembers.id, memberId))
    .returning({ id: waitlistMembers.id });
  if (!released) throw new DomainError("NOT_FOUND", "Member not found");
  await deps.db.batch([
    deps.db.delete(waitlistSessions).where(eq(waitlistSessions.memberId, memberId)),
    deps.db.delete(pushSubscriptions).where(eq(pushSubscriptions.memberId, memberId)),
  ]);
}

/** Staff: find members by email, phone or name, for support. */
export const MEMBERS_PAGE_SIZE = 50;

/** Staff's member list: everyone, newest first, a page at a time. A query of 3+ characters narrows it. */
export async function findMembers(deps: Deps, query: string, page = 1) {
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const like = `%${q.replace(/[%_]/g, "")}%`;
  const filter =
    q.length >= 3
      ? or(
          sql`lower(${waitlistMembers.email}) like ${like}`,
          sql`lower(${waitlistMembers.fullName}) like ${like}`,
          digits.length >= 4 ? sql`${waitlistMembers.phone} like ${`%${digits.slice(-10)}%`}` : sql`0`,
          /^cp-?[0-9a-z]{4}-?[0-9a-z]{2}$/.test(q)
            ? sql`replace(lower(${waitlistMembers.publicId}), '-', '') = ${q.replace(/-/g, "")}`
            : sql`0`,
        )
      : undefined;
  const [rows, [counted]] = await Promise.all([
    deps.db
      .select({
        member: waitlistMembers,
        // Friends who joined with this member's code.
        invited: sql<number>`(select count(*) from waitlist_members f where f.referred_by_id = ${waitlistMembers.id})`,
      })
      .from(waitlistMembers)
      .where(filter)
      .orderBy(desc(waitlistMembers.createdAt))
      .limit(MEMBERS_PAGE_SIZE)
      .offset((page - 1) * MEMBERS_PAGE_SIZE),
    deps.db.select({ n: count() }).from(waitlistMembers).where(filter),
  ]);
  return {
    total: Number(counted?.n ?? 0),
    page,
    pageSize: MEMBERS_PAGE_SIZE,
    members: rows.map(({ member: row, invited }) => ({
      id: row.id,
      userId: userId(row.publicId),
      fullName: row.fullName,
      email: row.email,
      phone: row.phone,
      area: row.area,
      city: row.city,
      state: row.state,
      salary: row.salaryRange,
      invited: Number(invited),
      referred: row.referredById !== null,
      joinedAt: row.createdAt.toISOString(),
      device: row.deviceKey ? { label: row.deviceAgent, since: row.deviceBoundAt?.toISOString() ?? null } : null,
    })),
  };
}

/** Always answers the same way, so it cannot be used to test who is on the list. */
export async function requestSignInLink(deps: Deps, email: string): Promise<void> {
  assertLiveEmail(deps);
  const [member] = await deps.db.select().from(waitlistMembers).where(eq(waitlistMembers.email, email)).limit(1);
  if (member) await sendLinkEmail(deps, member, "signin").catch(() => false);
}


/* ------------------------------------------------------------------ *
 * Phone verification
 * ------------------------------------------------------------------ */

async function otpHash(deps: Deps, memberId: string, code: string): Promise<string> {
  return hmacSha256Hex(deps.config.secret, `waitlist-otp:${memberId}:${code}`);
}

function sixDigits(): string {
  for (;;) {
    const value = new DataView(randomBytes(4).buffer).getUint32(0);
    if (value < 4_294_000_000) return String(value % 1_000_000).padStart(6, "0");
  }
}

export async function sendPhoneCode(deps: Deps, member: Member): Promise<MemberView> {
  if (member.phoneVerifiedAt) return memberView(deps, member);
  if (!smsLive(deps)) throw new DomainError("INVALID_TRANSITION", "Phone verification opens soon. We'll let you know.");
  const at = now(deps);
  const code = sixDigits();
  const [claimed] = await deps.db
    .update(waitlistMembers)
    .set({
      otpHash: await otpHash(deps, member.id, code),
      otpExpiresAt: new Date(at.getTime() + OTP_TTL_MS),
      otpSentAt: at,
      otpSends: sql`${waitlistMembers.otpSends} + 1`,
      otpAttempts: 0,
    })
    .where(
      and(
        eq(waitlistMembers.id, member.id),
        isNull(waitlistMembers.phoneVerifiedAt),
        lt(waitlistMembers.otpSends, MAX_OTP_SENDS),
        or(isNull(waitlistMembers.otpSentAt), lt(waitlistMembers.otpSentAt, new Date(at.getTime() - OTP_RESEND_SECONDS * 1000))),
      ),
    )
    .returning();
  if (!claimed) {
    const view = await memberView(deps, member);
    throw new DomainError(
      "RATE_LIMITED",
      member.otpSends >= MAX_OTP_SENDS ? "Too many codes sent. Please contact support." : "Please wait before asking for another code",
      { resendInSeconds: view.resendInSeconds },
    );
  }
  await deps.sms.send({
    to: member.phone,
    message: `Your CreditPay code is ${code}. It expires in 10 minutes. Never share it.`,
  });
  return memberView(deps, claimed);
}

export async function verifyPhoneCode(deps: Deps, member: Member, code: string): Promise<MemberView> {
  if (member.phoneVerifiedAt) return memberView(deps, member);
  if (!member.otpHash) throw new DomainError("INVALID_TRANSITION", "Request a code first");
  const at = now(deps);
  // Count the attempt before comparing, so parallel guesses cannot exceed the cap.
  const [counted] = await deps.db
    .update(waitlistMembers)
    .set({ otpAttempts: sql`${waitlistMembers.otpAttempts} + 1` })
    .where(
      and(eq(waitlistMembers.id, member.id), lt(waitlistMembers.otpAttempts, MAX_OTP_ATTEMPTS), gt(waitlistMembers.otpExpiresAt, at)),
    )
    .returning({ otpHash: waitlistMembers.otpHash });
  const matches = counted?.otpHash != null && timingSafeEqual(counted.otpHash, await otpHash(deps, member.id, code));
  if (!matches) throw new DomainError("VALIDATION_FAILED", "Incorrect OTP. Kindly check it and try again.", { fields: ["code"] });
  const [verified] = await deps.db
    .update(waitlistMembers)
    .set({ phoneVerifiedAt: at, otpHash: null })
    .where(eq(waitlistMembers.id, member.id))
    .returning();
  return memberView(deps, verified ?? member);
}

/* ------------------------------------------------------------------ *
 * Push subscriptions and email opt-out
 * ------------------------------------------------------------------ */

export async function savePushSubscription(
  deps: Deps,
  member: Member,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  userAgent: string | null,
): Promise<MemberView> {
  await deps.db
    .insert(pushSubscriptions)
    .values({
      memberId: member.id,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
      createdAt: now(deps),
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { memberId: member.id, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth, disabledAt: null },
    });
  return memberView(deps, member);
}

export async function removePushSubscription(deps: Deps, member: Member, endpoint: string): Promise<void> {
  await deps.db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.memberId, member.id), eq(pushSubscriptions.endpoint, endpoint)));
}

export async function unsubscribeEmail(deps: Deps, memberId: string, signature: string): Promise<boolean> {
  if (!UUID.test(memberId)) return false;
  if (!timingSafeEqual(signature, await unsubscribeSignature(deps, memberId))) return false;
  await deps.db
    .update(waitlistMembers)
    .set({ emailOptOutAt: now(deps) })
    .where(and(eq(waitlistMembers.id, memberId), isNull(waitlistMembers.emailOptOutAt)));
  return true;
}

/** Loads members by id in D1-sized chunks. */
export async function membersById(deps: Deps, ids: string[]): Promise<Map<string, Member>> {
  const found = new Map<string, Member>();
  for (const part of chunks([...new Set(ids)])) {
    for (const row of await deps.db.select().from(waitlistMembers).where(inArray(waitlistMembers.id, part))) found.set(row.id, row);
  }
  return found;
}

/* ------------------------------------------------------------------ *
 * Referral leaderboard
 * ------------------------------------------------------------------ */

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  /** ox****gy@gmail.com: enough for owners to recognise themselves. */
  email: string;
  /** Friends who joined with this member's code. */
  invites: number;
  you: boolean;
}

/**
 * Members ranked by invitations: friends who joined with their code. Ties go to whoever got there
 * first. Returns the top entries, the member's own place and how many people are on the list.
 */
export async function leaderboard(deps: Deps, member: Member, limit = 20) {
  type Row = { id: string; member_no: number | null; public_id: string | null; email: string; invites: number; place: number };
  const ranked = sql`
    with counts as (
      select r.id, r.member_no, r.public_id, r.email, count(m.id) as invites, max(m.created_at) as reached
      from waitlist_members m join waitlist_members r on r.id = m.referred_by_id
      group by r.id
    )
    select id, member_no, public_id, email, invites, rank() over (order by invites desc, reached asc) as place
    from counts`;
  const [top, [mine], [totals], line] = await Promise.all([
    deps.db.all<Row>(sql`${ranked} order by place, member_no limit ${limit}`),
    deps.db.all<Row>(sql`select * from (${ranked}) where id = ${member.id}`),
    deps.db.all<{ members: number }>(sql`select count(*) as members from waitlist_members`),
    linePosition(deps, member.id),
  ]);
  const entry = (row: Row): LeaderboardEntry => ({
    rank: Number(row.place),
    userId: userId(row.public_id),
    email: protectEmail(row.email),
    invites: Number(row.invites),
    you: row.id === member.id,
  });
  return {
    entries: top.map(entry),
    you: mine
      ? entry(mine)
      : { rank: null, userId: userId(member.publicId), email: protectEmail(member.email), invites: 0, you: true },
    position: line.position,
    members: Number(totals?.members ?? 0),
  };
}

/** The member's optional choices. Turning news and offers on or off is recorded with the time. */
export async function updatePreferences(deps: Deps, member: Member, input: { marketingOptIn: boolean }): Promise<MemberView> {
  const [updated = member] = await deps.db
    .update(waitlistMembers)
    .set({ marketingOptIn: input.marketingOptIn, marketingOptInAt: now(deps) })
    .where(eq(waitlistMembers.id, member.id))
    .returning();
  return memberView(deps, updated);
}

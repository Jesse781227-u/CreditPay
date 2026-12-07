import { generateAuthenticationOptions, generateRegistrationOptions } from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { DomainError } from "@creditpay/shared";
import { and, eq, ne } from "drizzle-orm";
import type { Deps } from "../config";
import { memberPasskeys, pushSubscriptions, waitlistMembers, waitlistSessions } from "../db/schema";
import { SimpleWebAuthnVerifier, type PasskeyVerifier } from "../integrations/passkey/verifier";
import { hmacSha256Hex, randomBytes, timingSafeEqual } from "../lib/crypto";
import { deviceLabel } from "../lib/device";
import { issueSession, memberView, now, type Member, type MemberView } from "./waitlist";

/**
 * Fingerprint/face sign-in. A member turns it on from their page; the phone saves a passkey to their
 * Google or Apple account. After reinstalling the app (which wipes its storage, phone key included),
 * signing in with the passkey proves it's them and moves the account onto the new install. One phone
 * at a time still holds: the old install's sessions and notifications end.
 */

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
type Purpose = "register" | "login";

const encoder = new TextEncoder();
/** UTF-8 bytes on a plain ArrayBuffer, as SimpleWebAuthn's types ask. */
const utf8 = (text: string) => new Uint8Array(encoder.encode(text));
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function fromB64urlText(value: string): string {
  try {
    return new TextDecoder().decode(
      Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=")), (c) => c.charCodeAt(0)),
    );
  } catch {
    return "";
  }
}

export function rpId(deps: Deps): string {
  return deps.config.rpId || new URL(deps.config.publicUrl).hostname;
}

const verifier = (deps: Deps): PasskeyVerifier => deps.passkeys ?? new SimpleWebAuthnVerifier();

/**
 * Challenges are signed, not stored: asking for one writes nothing, so the public sign-in endpoint
 * can't be used to fill the database. They expire after five minutes.
 */
async function challengeFor(deps: Deps, purpose: Purpose, subject: string): Promise<Uint8Array<ArrayBuffer>> {
  const expires = now(deps).getTime() + CHALLENGE_TTL_MS;
  const nonce = b64url(randomBytes(16));
  const body = `${purpose}.${subject}.${expires}.${nonce}`;
  const mac = (await hmacSha256Hex(deps.config.secret, `passkey-challenge:${body}`)).slice(0, 32);
  return utf8(`${body}.${mac}`);
}

async function challengeValid(deps: Deps, challenge: string, purpose: Purpose, subject: string | null): Promise<boolean> {
  const [p, s, expiresText, nonce, mac] = fromB64urlText(challenge).split(".");
  if (p !== purpose || !s || !nonce || !mac || (subject !== null && s !== subject)) return false;
  if (!(Number(expiresText) > now(deps).getTime())) return false;
  const expected = (await hmacSha256Hex(deps.config.secret, `passkey-challenge:${p}.${s}.${expiresText}.${nonce}`)).slice(0, 32);
  return timingSafeEqual(mac, expected);
}

function originAllowed(deps: Deps, origin: string): boolean {
  try {
    const url = new URL(origin);
    const id = rpId(deps);
    const onDomain = url.hostname === id || url.hostname.endsWith(`.${id}`);
    const secure = url.protocol === "https:" || url.hostname === "localhost";
    return onDomain && secure;
  } catch {
    return false;
  }
}

/** What the browser signed: its challenge, origin and ceremony type. Checked before the signature. */
async function readClientData(
  deps: Deps,
  clientDataJSON: string,
  type: "webauthn.create" | "webauthn.get",
  purpose: Purpose,
  subject: string | null,
) {
  let data: { type?: string; challenge?: string; origin?: string } = {};
  try {
    data = JSON.parse(fromB64urlText(clientDataJSON)) as typeof data;
  } catch {
    /* falls through to the error below */
  }
  const fail = new DomainError("UNAUTHENTICATED", "That didn't work. Try again.");
  if (data.type !== type || !data.challenge || !data.origin) throw fail;
  if (!(await challengeValid(deps, data.challenge, purpose, subject))) throw new DomainError("UNAUTHENTICATED", "That took too long. Try again.");
  if (!originAllowed(deps, data.origin)) throw fail;
  return { challenge: data.challenge, origin: data.origin, rpId: rpId(deps) };
}

/* ---------------- Turning it on (signed in) ---------------- */

export async function passkeyRegistrationOptions(deps: Deps, member: Member) {
  const existing = await deps.db.select({ id: memberPasskeys.id, transports: memberPasskeys.transports }).from(memberPasskeys).where(eq(memberPasskeys.memberId, member.id));
  return generateRegistrationOptions({
    rpName: "CreditPay",
    rpID: rpId(deps),
    userID: utf8(member.id),
    userName: member.email,
    userDisplayName: member.fullName,
    challenge: await challengeFor(deps, "register", member.id),
    attestationType: "none",
    // Don't offer to save a second passkey on a phone that already has one.
    excludeCredentials: existing.map((row) => ({ id: row.id, transports: row.transports ? JSON.parse(row.transports) : undefined })),
    // The phone's own screen lock: fingerprint, face or PIN.
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", userVerification: "required" },
  });
}

export async function registerPasskey(deps: Deps, member: Member, response: RegistrationResponseJSON, userAgent: string | null): Promise<MemberView> {
  const check = await readClientData(deps, response?.response?.clientDataJSON ?? "", "webauthn.create", "register", member.id);
  const passkey = await verifier(deps).register(response, check);
  if (!passkey) throw new DomainError("UNAUTHENTICATED", "We couldn't set up fingerprint sign-in. Try again.");
  const [taken] = await deps.db.select({ memberId: memberPasskeys.memberId }).from(memberPasskeys).where(eq(memberPasskeys.id, passkey.id)).limit(1);
  if (taken && taken.memberId !== member.id) throw new DomainError("CONFLICT", "This passkey belongs to another account.");
  if (!taken) {
    await deps.db.insert(memberPasskeys).values({
      id: passkey.id,
      memberId: member.id,
      publicKey: passkey.publicKey,
      counter: passkey.counter,
      transports: JSON.stringify(passkey.transports),
      deviceAgent: deviceLabel(userAgent),
      createdAt: now(deps),
    });
  }
  return memberView(deps, member);
}

/* ---------------- Signing in (after a reinstall) ---------------- */

export async function passkeyLoginOptions(deps: Deps) {
  // No list of accounts: the phone offers whichever CreditPay passkey it has.
  return generateAuthenticationOptions({
    rpID: rpId(deps),
    challenge: await challengeFor(deps, "login", "-"),
    userVerification: "required",
  });
}

export async function passkeyLogin(
  deps: Deps,
  response: AuthenticationResponseJSON,
  deviceKey: string | null,
  userAgent: string | null,
): Promise<{ token: string; member: MemberView }> {
  if (!deviceKey) throw new DomainError("FORBIDDEN", "Open CreditPay from the app on your phone to sign in.", { reason: "no_device" });
  const check = await readClientData(deps, response?.response?.clientDataJSON ?? "", "webauthn.get", "login", null);

  const [stored] = await deps.db.select().from(memberPasskeys).where(eq(memberPasskeys.id, String(response.id ?? ""))).limit(1);
  if (!stored) {
    throw new DomainError("UNAUTHENTICATED", "That passkey isn't linked to a CreditPay account any more. Ask CreditPay support for a sign-in link.");
  }
  const counter = await verifier(deps).authenticate(response, check, {
    id: stored.id,
    publicKey: stored.publicKey,
    counter: stored.counter,
    transports: stored.transports ? (JSON.parse(stored.transports) as string[]) : [],
  });
  if (counter === null) throw new DomainError("UNAUTHENTICATED", "We couldn't confirm it's you. Try again.");
  await deps.db.update(memberPasskeys).set({ counter, lastUsedAt: now(deps) }).where(eq(memberPasskeys.id, stored.id));

  const [member] = await deps.db.select().from(waitlistMembers).where(eq(waitlistMembers.id, stored.memberId)).limit(1);
  if (!member) throw new DomainError("UNAUTHENTICATED", "This account no longer exists.");

  let current = member;
  if (member.deviceKey !== deviceKey) {
    const [other] = await deps.db
      .select({ id: waitlistMembers.id })
      .from(waitlistMembers)
      .where(and(eq(waitlistMembers.deviceKey, deviceKey), ne(waitlistMembers.id, member.id)))
      .limit(1);
    if (other) throw new DomainError("FORBIDDEN", "This phone is already signed in to another CreditPay account.", { reason: "device_taken" });
    // The account moves to this install. The old one is signed out and stops getting notifications.
    const [moved] = await deps.db
      .update(waitlistMembers)
      .set({ deviceKey, deviceBoundAt: now(deps), deviceAgent: deviceLabel(userAgent) })
      .where(eq(waitlistMembers.id, member.id))
      .returning();
    await deps.db.batch([
      deps.db.delete(waitlistSessions).where(eq(waitlistSessions.memberId, member.id)),
      deps.db.delete(pushSubscriptions).where(eq(pushSubscriptions.memberId, member.id)),
    ]);
    current = moved ?? member;
  }
  return { token: await issueSession(deps, current.id), member: await memberView(deps, current) };
}

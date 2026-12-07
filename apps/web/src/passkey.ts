import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { call, memberToken, type Member } from "./api";

/**
 * Fingerprint/face sign-in (passkeys). The phone saves a passkey to the member's Google or Apple
 * account, so it survives uninstalling CreditPay; signing in with it moves the account onto the new
 * install. Server side: apps/waitlist/src/services/passkeys.ts.
 */

let checked: Promise<boolean> | null = null;

/** Whether this phone can use fingerprint sign-in here. Apps on an old address (workers.dev) can't. */
export function passkeysAvailable(): Promise<boolean> {
  checked ??= (async () => {
    if (!browserSupportsWebAuthn()) return false;
    const { passkeyDomain } = await call<{ passkeyDomain: string }>("GET", "/waitlist/config");
    const host = location.hostname;
    if (host !== passkeyDomain && !host.endsWith(`.${passkeyDomain}`)) return false;
    return platformAuthenticatorIsAvailable();
  })().catch(() => false);
  return checked;
}

/** The person closed the fingerprint prompt, or the phone said no: nothing to report. */
export function cancelled(error: unknown): boolean {
  const name = (error as { name?: string })?.name;
  return name === "NotAllowedError" || name === "AbortError";
}

export async function turnOnPasskey(): Promise<Member> {
  const token = memberToken.get();
  const optionsJSON = await call<PublicKeyCredentialCreationOptionsJSON>("POST", "/waitlist/me/passkey/options", undefined, token);
  const response = await startRegistration({ optionsJSON });
  return call<Member>("POST", "/waitlist/me/passkey", { response }, token);
}

export async function signInWithPasskey(): Promise<Member> {
  const optionsJSON = await call<PublicKeyCredentialRequestOptionsJSON>("POST", "/waitlist/passkey/options");
  const response = await startAuthentication({ optionsJSON });
  const result = await call<{ token: string; member: Member }>("POST", "/waitlist/passkey/signin", { response });
  memberToken.set(result.token);
  return result.member;
}

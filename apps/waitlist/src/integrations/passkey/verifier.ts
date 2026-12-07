import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, AuthenticatorTransportFuture, RegistrationResponseJSON } from "@simplewebauthn/server";

export interface PasskeyCheck {
  /** Already checked by the caller (signed, unexpired, for this purpose); passed through as-is. */
  challenge: string;
  origin: string;
  rpId: string;
}

export interface NewPasskey {
  id: string;
  /** base64url */
  publicKey: string;
  counter: number;
  transports: string[];
}

export interface StoredPasskey {
  id: string;
  publicKey: string;
  counter: number;
  transports: string[];
}

/** The signature checks, behind an interface so tests don't need a real authenticator. */
export interface PasskeyVerifier {
  register(response: RegistrationResponseJSON, check: PasskeyCheck): Promise<NewPasskey | null>;
  /** Returns the new signature counter, or null if the signature doesn't verify. */
  authenticate(response: AuthenticationResponseJSON, check: PasskeyCheck, passkey: StoredPasskey): Promise<number | null>;
}

const toB64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function fromB64url(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "="));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export class SimpleWebAuthnVerifier implements PasskeyVerifier {
  async register(response: RegistrationResponseJSON, check: PasskeyCheck): Promise<NewPasskey | null> {
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge: check.challenge,
      expectedOrigin: check.origin,
      expectedRPID: check.rpId,
      requireUserVerification: true,
    }).catch(() => null);
    if (!result?.verified) return null;
    const { credential } = result.registrationInfo;
    return { id: credential.id, publicKey: toB64url(credential.publicKey), counter: credential.counter, transports: credential.transports ?? [] };
  }

  async authenticate(response: AuthenticationResponseJSON, check: PasskeyCheck, passkey: StoredPasskey): Promise<number | null> {
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: check.challenge,
      expectedOrigin: check.origin,
      expectedRPID: check.rpId,
      requireUserVerification: true,
      credential: {
        id: passkey.id,
        publicKey: fromB64url(passkey.publicKey),
        counter: passkey.counter,
        transports: passkey.transports as AuthenticatorTransportFuture[],
      },
    }).catch(() => null);
    return result?.verified ? result.authenticationInfo.newCounter : null;
  }
}

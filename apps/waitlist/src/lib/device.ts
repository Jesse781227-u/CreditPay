import { sha256Hex } from "./crypto";

/**
 * Device proof. The app creates an ECDSA P-256 key on first run and stores it so it can't be
 * exported. Each request carries the public key and a signature over
 *   METHOD \n /path?query \n timestamp \n sha256(body)
 * A copied session token is useless without the key, which never leaves the phone.
 */

export const DEVICE_HEADERS = { key: "x-device-key", time: "x-device-time", signature: "x-device-signature" } as const;
const MAX_SKEW_MS = 5 * 60 * 1000;
const KEY_PATTERN = /^[A-Za-z0-9_-]{86,88}$/; // 65-byte uncompressed P-256 point, base64url
const SIG_PATTERN = /^[A-Za-z0-9_-]{85,88}$/; // 64-byte r||s, base64url

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function signedPayload(method: string, pathAndQuery: string, time: string, bodyHash: string): string {
  return `${method.toUpperCase()}\n${pathAndQuery}\n${time}\n${bodyHash}`;
}

/** The verified device key, or null when the headers are missing, stale or don't verify. */
export async function verifyDevice(request: Request, body: string, now: Date): Promise<string | null> {
  const key = request.headers.get(DEVICE_HEADERS.key) ?? "";
  const time = request.headers.get(DEVICE_HEADERS.time) ?? "";
  const signature = request.headers.get(DEVICE_HEADERS.signature) ?? "";
  if (!KEY_PATTERN.test(key) || !SIG_PATTERN.test(signature) || !/^\d{13}$/.test(time)) return null;
  if (Math.abs(now.getTime() - Number(time)) > MAX_SKEW_MS) return null;
  try {
    const raw = fromBase64Url(key);
    if (raw.length !== 65 || raw[0] !== 4) return null;
    const publicKey = await crypto.subtle.importKey("raw", raw, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const url = new URL(request.url);
    const payload = signedPayload(request.method, url.pathname + url.search, time, await sha256Hex(body));
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      fromBase64Url(signature),
      new TextEncoder().encode(payload),
    );
    return ok ? key : null;
  } catch {
    return null;
  }
}

/** "iPhone, Safari" style label for staff, from the user agent. */
export function deviceLabel(userAgent: string | null): string | null {
  if (!userAgent) return null;
  const model = /iPhone|iPad/.exec(userAgent)?.[0] ?? (/Android/.test(userAgent) ? "Android" : /Windows|Mac OS X|Linux/.exec(userAgent)?.[0]?.replace("Mac OS X", "Mac"));
  const browser = /CriOS|Chrome\//.test(userAgent) && !/Edg/.test(userAgent) ? "Chrome" : /Edg/.test(userAgent) ? "Edge" : /Firefox|FxiOS/.test(userAgent) ? "Firefox" : /Safari/.test(userAgent) ? "Safari" : null;
  return [model, browser].filter(Boolean).join(", ").slice(0, 60) || null;
}

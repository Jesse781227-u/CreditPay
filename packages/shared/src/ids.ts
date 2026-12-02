/**
 * Identifier and human-readable reference generation.
 * All randomness comes from Web Crypto so this works on Workers and Node.
 */

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // no I, L, O, U

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function randomToken(bytes = 32): string {
  return base64UrlEncode(randomBytes(bytes));
}

/** Crockford base32 encoding used for short public references. */
export function crockford(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += CROCKFORD[(value << (5 - bits)) & 31];
  return output;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const PREFIXES = {
  user: "usr",
  customer: "cus",
  vendor: "ven",
  purchaseRequest: "prq",
  transaction: "txn",
  transfer: "trf",
  journal: "jnl",
  repayment: "rpy",
  refund: "rfd",
  session: "ses",
} as const;

export type IdKind = keyof typeof PREFIXES;

export function newId(kind: IdKind): string {
  return `${PREFIXES[kind]}_${crypto.randomUUID()}`;
}

/**
 * Public reference, e.g. PR-7Q4M2X. The random part is generated with crypto and is
 * not sequential, so references do not leak volume.
 */
export function newReference(
  kind: "PR" | "TX" | "TR" | "RP" | "RF" | "JN" | "VEN" | "CUS" | "APP",
): string {
  const year = new Date().getUTCFullYear();
  return `${kind}-${year}-${crockford(randomBytes(5)).slice(0, 8)}`;
}

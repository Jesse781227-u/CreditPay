/**
 * Money is always an integer number of kobo. One naira = 100 kobo.
 * Floating point is never used for money anywhere in this codebase.
 */

export type Kobo = number;

const MAX_KOBO = 9_000_000_000_000; // ₦90bn, comfortably inside Number.MAX_SAFE_INTEGER

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

export function assertKobo(value: number, field = "amount"): Kobo {
  if (!Number.isInteger(value)) {
    throw new MoneyError(`${field} must be an integer number of kobo, received ${value}`);
  }
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${field} exceeds the safe integer range`);
  }
  if (value < 0) {
    throw new MoneyError(`${field} must not be negative`);
  }
  if (value > MAX_KOBO) {
    throw new MoneyError(`${field} exceeds the supported maximum of ${MAX_KOBO} kobo`);
  }
  return value;
}

export function assertPositiveKobo(value: number, field = "amount"): Kobo {
  assertKobo(value, field);
  if (value === 0) throw new MoneyError(`${field} must be greater than zero`);
  return value;
}

/** Parse a naira string ("1,250.50", "1250", "0.99") into kobo without floats. */
export function nairaToKobo(input: string): Kobo {
  const cleaned = input.trim().replace(/,/g, "");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) throw new MoneyError(`Invalid naira amount: ${JSON.stringify(input)}`);
  const whole = BigInt(match[1] as string);
  const fraction = BigInt(((match[2] ?? "") + "00").slice(0, 2));
  const kobo = whole * 100n + fraction;
  if (kobo > BigInt(MAX_KOBO)) throw new MoneyError("Amount exceeds the supported maximum");
  return Number(kobo);
}

/** Format kobo as a naira string with thousands separators, e.g. 100050 -> "1,000.50". */
export function formatKobo(kobo: Kobo): string {
  assertKobo(kobo);
  const whole = Math.floor(kobo / 100);
  const fraction = kobo % 100;
  return `${whole.toLocaleString("en-NG")}.${String(fraction).padStart(2, "0")}`;
}

export function formatNaira(kobo: Kobo): string {
  return `₦${formatKobo(kobo)}`;
}

export function addKobo(a: Kobo, b: Kobo): Kobo {
  return assertKobo(a + b);
}

export function subKobo(a: Kobo, b: Kobo): Kobo {
  if (b > a) throw new MoneyError("Subtraction would produce a negative amount");
  return assertKobo(a - b);
}

export function sumKobo(values: readonly Kobo[]): Kobo {
  return assertKobo(values.reduce((total, value) => total + assertKobo(value), 0));
}

/** Multiply kobo by an integer quantity. Rates must be expressed in basis points. */
export function applyBasisPoints(kobo: Kobo, basisPoints: number): Kobo {
  if (!Number.isInteger(basisPoints) || basisPoints < 0) {
    throw new MoneyError("basisPoints must be a non-negative integer");
  }
  return assertKobo(Math.floor((kobo * basisPoints) / 10_000));
}

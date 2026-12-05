/** Masking helpers for anything that may appear in a dashboard, log or notification. */

export function maskAccountNumber(accountNumber: string): string {
  const digits = accountNumber.replace(/\D/g, "");
  if (digits.length <= 4) return "****";
  return `${"*".repeat(digits.length - 4)}${digits.slice(-4)}`;
}

export function maskPhone(phone: string): string {
  if (phone.length <= 6) return "****";
  return `${phone.slice(0, 4)}****${phone.slice(-3)}`;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "****";
  const visible = local.slice(0, 2);
  return `${visible}${"*".repeat(Math.max(1, local.length - 2))}@${domain}`;
}

/**
 * Email shown on the public waitlist leaderboard: first two and last two characters of the name part,
 * so owners recognise themselves and others can't read it. ox****gy@gmail.com. Short names show less.
 */
export function protectEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "****";
  if (local.length >= 6) return `${local.slice(0, 2)}****${local.slice(-2)}@${domain}`;
  if (local.length >= 3) return `${local[0]}****${local.slice(-1)}@${domain}`;
  return `${local[0]}****@${domain}`;
}

/** Customer references shown to vendors: enough to identify, not enough to enumerate. */
export function customerReference(id: string): string {
  return `CUS-${id.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase()}`;
}

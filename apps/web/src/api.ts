import { deviceHeaders } from "./device";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: string[] = [],
    readonly resendInSeconds = 0,
    /** Why, when the server says: "other_device", "device_taken", "no_device". */
    readonly reason = "",
  ) {
    super(message);
  }
}

const MEMBER_KEY = "creditpay.waitlist";
const STAFF_KEY = "creditpay.staff";
const REF_KEY = "creditpay.ref";

function stored(storage: () => Storage, key: string) {
  return {
    get: () => {
      try {
        return storage().getItem(key);
      } catch {
        return null;
      }
    },
    set: (value: string) => {
      try {
        storage().setItem(key, value);
      } catch {
        /* private mode: the session lasts as long as the page */
      }
    },
    clear: () => {
      try {
        storage().removeItem(key);
      } catch {
        /* ignore */
      }
    },
  };
}

/** Kept on the device so members land on their page when they come back. */
export const memberToken = stored(() => localStorage, MEMBER_KEY);
/** Staff sessions end with the tab. */
export const staffToken = stored(() => sessionStorage, STAFF_KEY);
/** The referral code a visitor arrived with, kept until they join. */
export const referral = stored(() => localStorage, REF_KEY);

export async function call<T>(method: string, path: string, body?: unknown, token?: string | null): Promise<T> {
  let response: Response;
  const text = body === undefined ? "" : JSON.stringify(body);
  try {
    // Waitlist requests prove they come from this phone (see device.ts).
    const signed = path.startsWith("/waitlist") ? await deviceHeaders(method, `/api/v1${path}`, text) : {};
    response = await fetch(`/api/v1${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...signed,
      },
      ...(body === undefined ? {} : { body: text }),
    });
  } catch {
    throw new ApiError(0, "No connection. Please check your internet and try again.");
  }
  const json = (await response.json().catch(() => null)) as {
    data?: T;
    error?: { message?: string; details?: unknown };
  } | null;
  if (!response.ok || json?.data === undefined) {
    const known = response.status < 500 ? json?.error : undefined;
    const details = known?.details as { fields?: string[]; resendInSeconds?: number; reason?: string } | { path: string }[] | undefined;
    const fields = Array.isArray(details) ? details.map((issue) => issue.path) : (details?.fields ?? []);
    throw new ApiError(
      response.status,
      Array.isArray(details) ? "Please check the highlighted fields." : (known?.message ?? "Something went wrong. Please try again."),
      fields,
      Array.isArray(details) ? 0 : (details?.resendInSeconds ?? 0),
      Array.isArray(details) ? "" : (details?.reason ?? ""),
    );
  }
  return json.data;
}

/** One entry in the in-app notifications list. */
export interface InboxItem {
  id: string;
  kind: "welcome" | "confirmed" | "friend_joined" | "friend_confirmed" | "announcement";
  title: string;
  body: string;
  /** ISO time */
  at: string;
}

export interface Member {
  /** e.g. CP-7Q4K-2M. Random. */
  userId: string;
  /** Place in line, 1 = front. */
  position: number;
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
  referrals: { joined: number; verified: number };
  pushDevices: number;
  marketingOptIn: boolean;
  phoneVerificationAvailable: boolean;
  resendInSeconds: number;
  joinedAt: string;
}

export interface AddressSuggestion {
  label: string;
  area: string;
  city: string;
  state: string;
}

export interface JoinInput {
  marketingOptIn: boolean;
  fullName: string;
  email: string;
  phone: string;
  /** The designer's single field: "Street No. and Name, Area/Neighborhood, City, State." */
  address: string;
  salaryRange: string;
  /** From a referral link, or typed into the form. */
  referralCode?: string | undefined;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  /** Masked, e.g. ox****gy@gmail.com. */
  email: string;
  /** Friends who joined with this member's code and confirmed their email. */
  invites: number;
  you: boolean;
}
export interface LeaderboardData {
  entries: LeaderboardEntry[];
  you: Omit<LeaderboardEntry, "rank"> & { rank: number | null };
  /** This member's place in line. */
  position: number;
  /** This member's friends who joined but haven't confirmed their email yet. */
  pending: number;
  /** Everyone on the waitlist. */
  members: number;
}

export type RedeemResult =
  | { signedIn: true; token: string; member: Member }
  | { signedIn: false; emailVerified: true; reason: "other_device" | "device_taken" };

/** Bump when the waitlist notice changes; stored with each member's consent. */
export const CONSENT_VERSION = "waitlist-3";

const me = () => memberToken.get();

export const waitlist = {
  config: () => call<{ vapidPublicKey: string | null }>("GET", "/waitlist/config"),
  leaderboard: () => call<LeaderboardData>("GET", "/waitlist/me/leaderboard", undefined, me()),
  addressSearch: (q: string, quick = false) =>
    call<AddressSuggestion[]>("GET", `/waitlist/address?q=${encodeURIComponent(q)}${quick ? "&quick=1" : ""}`),
  count: () => call<{ count: number | null }>("GET", "/waitlist/count"),
  referrer: (code: string) => call<{ firstName: string | null }>("GET", `/waitlist/referrer/${encodeURIComponent(code)}`),
  async join(input: JoinInput) {
    const result = await call<{ token: string; member: Member; welcomeEmailSent: boolean }>("POST", "/waitlist", {
      ...input,
      acceptedTerms: true,
      consentVersion: CONSENT_VERSION,
    });
    memberToken.set(result.token);
    referral.clear();
    return result;
  },
  /** Confirms the email. Signs in only on the phone the account is registered to. */
  async redeem(token: string) {
    const result = await call<RedeemResult>("POST", "/waitlist/link", { token });
    if (result.signedIn) memberToken.set(result.token);
    return result;
  },
  signIn: (email: string) => call<{ ok: true }>("POST", "/waitlist/signin", { email }),
  me: () => call<Member>("GET", "/waitlist/me", undefined, me()),
  setPreferences: (input: { marketingOptIn: boolean }) => call<Member>("POST", "/waitlist/me/preferences", input, me()),
  resendEmail: () => call<{ sent: boolean }>("POST", "/waitlist/me/email/resend", undefined, me()),
  sendCode: () => call<Member>("POST", "/waitlist/me/phone/send", undefined, me()),
  verifyCode: (code: string) => call<Member>("POST", "/waitlist/me/phone/verify", { code }, me()),
  savePush: (subscription: PushSubscriptionJSON) => call<Member>("POST", "/waitlist/me/push", subscription, me()),
  notifications: () => call<InboxItem[]>("GET", "/waitlist/me/notifications", undefined, me()),
  async signOut() {
    await call("POST", "/waitlist/me/signout", undefined, me()).catch(() => undefined);
    memberToken.clear();
  },
};

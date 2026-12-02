export type Step = "identity" | "otp" | "credentials";

export interface OnboardingState {
  step: Step;
  maskedPhone: string;
  resendInSeconds: number;
  userId: string | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: string[] = [],
    readonly resendInSeconds = 0,
  ) {
    super(message);
  }
}

const TOKEN_KEY = "creditpay.signup";

/** Lives only as long as the tab. It opens the sign-up steps and nothing else. */
export const signupToken = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (token: string) => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = signupToken.get();
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, "No connection. Please check your internet and try again.");
  }
  const json = (await response.json().catch(() => null)) as {
    data?: T;
    error?: { message?: string; details?: { fields?: string[]; resendInSeconds?: number } };
  } | null;
  if (!response.ok || json?.data === undefined) {
    const known = response.status < 500 ? json?.error : undefined;
    throw new ApiError(
      response.status,
      known?.message ?? "Something went wrong. Please try again.",
      known?.details?.fields,
      known?.details?.resendInSeconds,
    );
  }
  return json.data;
}

export interface Details {
  fullName: string;
  phone: string;
  email: string;
  address: string;
}

export const api = {
  async start(details: Details, consentVersion: string): Promise<OnboardingState> {
    signupToken.clear();
    const result = await call<OnboardingState & { token: string }>("POST", "/onboarding", {
      ...details,
      acceptedTerms: true,
      consentVersion,
    });
    signupToken.set(result.token);
    return result;
  },
  resume: () => call<OnboardingState>("GET", "/onboarding"),
  identity: (bvn: string, nin: string) => call<OnboardingState>("POST", "/onboarding/identity", { bvn, nin }),
  resend: () => call<OnboardingState>("POST", "/onboarding/otp/resend"),
  verify: (code: string) => call<OnboardingState>("POST", "/onboarding/otp/verify", { code }),
  complete: (password: string, pin: string) =>
    call<{ user: { loginId: string } }>("POST", "/onboarding/complete", { password, pin }),
};

import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  consentRecords,
  identityVerifications,
  onboardingApplications,
  userProfiles,
  users,
} from "@creditpay/database";
import { verifyPassword } from "../src/lib/crypto";
import { createTestContext, seedUser, type TestContext } from "./harness";

let ctx: TestContext;
beforeEach(async () => {
  ctx = await createTestContext();
});
afterEach(() => ctx.close());

const DETAILS = {
  fullName: "David Ebimobowei Dotimi",
  phone: "8139208443",
  email: "David@Example.ng",
  address: "No. 87 Soluyi Street, Sawmill Market, Mainland, Lagos State.",
  acceptedTerms: true,
  consentVersion: "draft-1",
};
const IDENTITY = { bvn: "12345678901", nin: "12345678901" };
const SECRET = { password: "Dream12_", pin: "7685" };

async function call(method: string, path: string, token?: string, body?: unknown) {
  const response = await ctx.app.request(`/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as any };
}
const start = async (details: object = DETAILS) =>
  (await call("POST", "/onboarding", undefined, details)).body.data.token as string;
const code = () => /code is (\d{6})/.exec(ctx.sms.sent.at(-1)?.message ?? "")?.[1] as string;
const wrong = () => (code() === "000000" ? "111111" : "000000");
const expireCooldown = () =>
  ctx.db.update(onboardingApplications).set({ otpSentAt: new Date(Date.now() - 60_000) });

describe("customer onboarding", () => {
  it("creates an active, verified customer who can sign in with the User ID", async () => {
    const token = await start();
    expect((await call("POST", "/onboarding/identity", token, IDENTITY)).body.data.step).toBe("otp");
    expect(ctx.sms.sent[0]?.to).toBe("+2348139208443");
    const verified = await call("POST", "/onboarding/otp/verify", token, { code: code() });
    expect(verified.body.data).toMatchObject({ step: "credentials" });
    const userId = verified.body.data.userId as string;
    expect(userId).toMatch(/^David\d{4}$/);

    const done = await call("POST", "/onboarding/complete", token, SECRET);
    expect(done.status).toBe(201);
    const [user] = await ctx.db.select().from(users).where(eq(users.email, "david@example.ng"));
    expect(user).toMatchObject({ status: "ACTIVE", loginId: userId, phone: "+2348139208443" });
    expect(user?.phoneVerifiedAt).toBeTruthy();
    expect(await verifyPassword("7685", user?.pinHash ?? "")).toBe(true);

    const [profile] = await ctx.db.select().from(userProfiles);
    expect(profile).toMatchObject({ firstName: "David", lastName: "Ebimobowei Dotimi", residentialAddress: DETAILS.address });
    expect(await ctx.db.select().from(identityVerifications)).toHaveLength(2);
    expect(await ctx.db.select().from(consentRecords)).toHaveLength(1);

    const login = await call("POST", "/auth/login", undefined, { userId: userId.toLowerCase(), password: SECRET.password });
    expect(login.status).toBe(200);
    expect((await call("GET", "/customers/me", login.body.data.token)).body.data.status).toBe("ACTIVE");
    expect((await call("GET", "/customers/me", done.body.data.token)).status).toBe(200);
  });

  it("never stores the BVN, NIN, code, PIN or password in the clear", async () => {
    const token = await start();
    await call("POST", "/onboarding/identity", token, { bvn: "22233344455", nin: "66677788899" });
    const otp = code();
    const rows = JSON.stringify(await ctx.db.select().from(onboardingApplications));
    for (const secret of ["22233344455", "66677788899", `"${otp}"`, token]) expect(rows).not.toContain(secret);
  });

  it("refuses to skip a step", async () => {
    const token = await start();
    expect((await call("POST", "/onboarding/otp/resend", token)).status).toBe(409);
    expect((await call("POST", "/onboarding/otp/verify", token, { code: "123456" })).status).toBe(409);
    expect((await call("POST", "/onboarding/complete", token, SECRET)).status).toBe(409);
    await call("POST", "/onboarding/identity", token, IDENTITY);
    expect((await call("POST", "/onboarding/complete", token, SECRET)).status).toBe(409);
    expect((await call("GET", "/onboarding", "nope")).status).toBe(401);
  });

  it("says which identity number failed and caps attempts", async () => {
    const token = await start();
    const bad = await call("POST", "/onboarding/identity", token, { bvn: "00045678901", nin: IDENTITY.nin });
    expect(bad.body.error.details.fields).toEqual(["bvn"]);
    expect(ctx.sms.sent).toHaveLength(0);
    for (let i = 0; i < 4; i += 1) {
      await call("POST", "/onboarding/identity", token, { bvn: "00045678901", nin: IDENTITY.nin });
    }
    expect((await call("POST", "/onboarding/identity", token, IDENTITY)).status).toBe(429);
  });

  it("locks a code after five wrong guesses, even for the right one", async () => {
    const token = await start();
    await call("POST", "/onboarding/identity", token, IDENTITY);
    for (let i = 0; i < 5; i += 1) {
      expect((await call("POST", "/onboarding/otp/verify", token, { code: wrong() })).status).toBe(400);
    }
    expect((await call("POST", "/onboarding/otp/verify", token, { code: code() })).status).toBe(400);
  });

  it("refuses an expired code", async () => {
    const token = await start();
    await call("POST", "/onboarding/identity", token, IDENTITY);
    await ctx.db.update(onboardingApplications).set({ otpExpiresAt: new Date(Date.now() - 1000) });
    expect((await call("POST", "/onboarding/otp/verify", token, { code: code() })).status).toBe(400);
  });

  it("enforces the resend wait, replaces the old code and caps sends", async () => {
    const token = await start();
    await call("POST", "/onboarding/identity", token, IDENTITY);
    const first = code();
    expect((await call("POST", "/onboarding/otp/resend", token)).status).toBe(429);
    await expireCooldown();
    const resent = await call("POST", "/onboarding/otp/resend", token);
    expect(resent.body.data.resendInSeconds).toBe(30);
    if (code() !== first) {
      expect((await call("POST", "/onboarding/otp/verify", token, { code: first })).status).toBe(400);
    }
    for (let i = 0; i < 3; i += 1) {
      await expireCooldown();
      await call("POST", "/onboarding/otp/resend", token);
    }
    await expireCooldown();
    expect((await call("POST", "/onboarding/otp/resend", token)).status).toBe(429);
    expect(ctx.sms.sent).toHaveLength(5);
  });

  it("completes once only", async () => {
    const token = await start();
    await call("POST", "/onboarding/identity", token, IDENTITY);
    await call("POST", "/onboarding/otp/verify", token, { code: code() });
    expect((await call("POST", "/onboarding/complete", token, SECRET)).status).toBe(201);
    expect((await call("POST", "/onboarding/complete", token, SECRET)).status).toBe(401);
    expect(await ctx.db.select().from(users)).toHaveLength(1);
  });

  it("refuses contact details that already belong to an account", async () => {
    const existing = await seedUser(ctx, { roles: ["customer"] });
    expect((await call("POST", "/onboarding", undefined, { ...DETAILS, phone: existing.phone })).status).toBe(409);
  });

  it.each([
    ["fullName", "David"],
    ["phone", "813920844"],
    ["email", "nope"],
    ["address", "No. 87 Soluyi Street, Sawmill Market, Mainland."],
    ["acceptedTerms", false],
  ])("rejects a bad %s", async (field, value) => {
    expect((await call("POST", "/onboarding", undefined, { ...DETAILS, [field]: value })).status).toBe(400);
  });

  it("refuses mock providers in production", async () => {
    ctx.deps.config = { ...ctx.deps.config, environment: "production" };
    expect((await call("POST", "/onboarding", undefined, DETAILS)).status).toBe(500);
  });

  it("no longer offers sign-up or phone verification without a code", async () => {
    const user = await seedUser(ctx, { roles: ["customer"], status: "PENDING_VERIFICATION" });
    expect((await call("POST", "/auth/register", undefined, {})).status).toBe(404);
    expect((await call("POST", "/auth/verify-phone", undefined, {})).status).toBe(404);
    const [row] = await ctx.db.select().from(users).where(eq(users.id, user.id));
    expect(row?.status).toBe("PENDING_VERIFICATION");
  });
});

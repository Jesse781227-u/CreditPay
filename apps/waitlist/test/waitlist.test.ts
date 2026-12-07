import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseAddress, tidyPlace } from "@creditpay/shared";
import { createApp as buildApp } from "../src/app";
import { notificationCampaigns, notificationDeliveries, pushSubscriptions, staffUsers as staffUsersTable, waitlistMembers } from "../src/db/schema";
import { dispatchNotifications } from "../src/services/campaigns";
import { createTestContext, newDevice, staffToken as signInStaff, type TestContext, type TestDevice } from "./harness";

let ctx: TestContext;
beforeEach(async () => {
  ctx = await createTestContext();
});
afterEach(async () => {
  await ctx.close();
});

const ADA = {
  fullName: "Ada  Obi",
  email: "Ada@Example.ng",
  phone: "0803 123 4567",
  address: "No. 27 Ring  Road, ring road,  ibadan , Oyo State.",
  salaryRange: "250k_500k",
  acceptedTerms: true,
  consentVersion: "waitlist-1",
};

/** Which simulated phone each session token belongs to, so calls sign with the right key. */
const phones = new Map<string, TestDevice>();
let stranger: TestDevice;
beforeEach(async () => {
  stranger = await newDevice();
});

async function call(method: string, path: string, token?: string, body?: unknown, app = ctx.app, device?: TestDevice) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  const phone = device ?? (token ? phones.get(token) : undefined) ?? stranger;
  const response = await app.request(`/api/v1${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(await phone.sign(method, `/api/v1${path}`, payload)),
    },
    ...(body === undefined ? {} : { body: payload }),
  });
  const text = await response.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: response.status, body: json };
}

async function join(overrides: object = {}, device?: TestDevice) {
  const phone = device ?? (await newDevice());
  const result = await call("POST", "/waitlist", undefined, { ...ADA, ...overrides }, ctx.app, phone);
  expect(result.status, JSON.stringify(result.body)).toBe(201);
  const data = result.body.data as { token: string; member: any; welcomeEmailSent: boolean };
  phones.set(data.token, phone);
  return { ...data, phone };
}

function linkToken(text: string): string {
  const match = /\/app\?link=([^\s"&<]+)/.exec(text);
  if (!match?.[1]) throw new Error(`no link in: ${text}`);
  return decodeURIComponent(match[1]);
}

const lastCode = () => /code is (\d{6})/.exec(ctx.sms.sent.at(-1)?.message ?? "")?.[1] as string;

describe("place names", () => {
  it("groups spelling variants and keeps short abbreviations", () => {
    expect(["  ikeja ", "IKEJA", "Ikeja"].map(tidyPlace)).toEqual(["Ikeja", "Ikeja", "Ikeja"]);
    expect(tidyPlace("nassarawa GRA")).toBe("Nassarawa GRA");
    expect(tidyPlace("old gra (phase 2)")).toBe("Old Gra (Phase 2)");
    expect(tidyPlace("port-harcourt")).toBe("Port-Harcourt");
  });

  it("reads area, city and state, and drops any street typed before them", () => {
    expect(parseAddress("bodija, ibadan, Oyo State.")).toEqual({ area: "Bodija", city: "Ibadan", state: "Oyo" });
    expect(parseAddress("Flat 3, 12 Aminu Kano Crescent, Wuse 2, Abuja, FCT")).toEqual({
      area: "Wuse 2",
      city: "Abuja",
      state: "FCT (Abuja)",
    });
    expect(parseAddress("Lekki, Lagos")).toHaveProperty("error", expect.stringMatching(/area, city and state/));
    expect(parseAddress("Lekki, Island, Atlantis")).toHaveProperty("error", expect.stringMatching(/state/));
  });
});

describe("joining the waitlist", () => {
  it("stores the bio, tidies the location and returns a referral link", async () => {
    const joined = await join();
    expect(joined.member).toMatchObject({
      firstName: "Ada",
      state: "Oyo",
      city: "Ibadan",
      area: "Ring Road",
      referrals: { joined: 0 },
    });
    expect(joined.member.referralCode).toMatch(/^[0-9A-Z]{7}$/);
    expect(joined.member.referralLink).toBe(`https://creditpay.test/?ref=${joined.member.referralCode}`);
    const [row] = await ctx.db.select().from(waitlistMembers);
    expect(row).toMatchObject({
      email: "ada@example.ng",
      phone: "+2348031234567",
      fullName: "Ada Obi",
      // No street is ever stored.
      address: "Ring Road, Ibadan, Oyo",
      marketingOptIn: false,
    });

    expect(joined.welcomeEmailSent).toBe(true);
    expect(ctx.email.sent).toHaveLength(1);
    expect(ctx.email.sent[0]?.to).toBe("ada@example.ng");

    const me = await call("GET", "/waitlist/me", joined.token);
    expect(me.body.data.referralCode).toBe(joined.member.referralCode);
  });

  it("refuses a second sign-up with the same email or phone", async () => {
    await join();
    const sameEmail = await call("POST", "/waitlist", undefined, { ...ADA, phone: "08099998888" });
    expect(sameEmail.status).toBe(409);
    expect(sameEmail.body.error.details.fields).toEqual(["email"]);
    const samePhone = await call("POST", "/waitlist", undefined, { ...ADA, email: "other@example.ng" });
    expect(samePhone.status).toBe(409);
  });

  it("rejects an incomplete address, an unknown state and a missing consent", async () => {
    const short = await call("POST", "/waitlist", undefined, { ...ADA, address: "Lekki" });
    expect(short.status).toBe(400);
    expect(short.body.error.details[0]).toMatchObject({ path: "address", message: expect.stringMatching(/area, city and state/) });
    expect((await call("POST", "/waitlist", undefined, { ...ADA, address: "1 Road, Area, Town, Atlantis" })).status).toBe(400);
    expect((await call("POST", "/waitlist", undefined, { ...ADA, acceptedTerms: false })).status).toBe(400);
  });

  it("only takes addresses in Oyo State for now", async () => {
    const lagos = await call("POST", "/waitlist", undefined, { ...ADA, address: "Allen Avenue, Ikeja, Lagos State" });
    expect(lagos.status).toBe(400);
    expect(lagos.body.error.details[0]).toMatchObject({ path: "address", message: expect.stringMatching(/Oyo State only/) });
    expect((await call("POST", "/waitlist", undefined, { ...ADA, address: "Bodija, Ibadan, Oyo" })).status).toBe(201);
  });

  it("credits the referrer the moment a friend joins, with no email check", async () => {
    const ada = await join();
    expect((await call("GET", `/waitlist/referrer/${ada.member.referralCode}`)).body.data.firstName).toBe("Ada");

    const ben = await join({
      fullName: "Ben Eze",
      email: "ben@example.ng",
      phone: "08055554444",
      referralCode: ada.member.referralCode.toLowerCase(),
    });
    expect(ben.member.position).toBe(2);
    const adaNow = (await call("GET", "/waitlist/me", ada.token)).body.data;
    expect(adaNow.referrals).toEqual({ joined: 1 });
    expect(adaNow.position).toBe(1);
  });



  it("opens in production without an email provider, but then sends no email and offers no sign-in links", async () => {
    const app = buildApp({ ...ctx.deps, config: { ...ctx.deps.config, environment: "production" } });
    const joined = await call("POST", "/waitlist", undefined, ADA, app, await newDevice());
    expect(joined.status).toBe(201);
    expect(joined.body.data.welcomeEmailSent).toBe(false);
    expect(ctx.email.sent).toHaveLength(0);
    expect((await call("POST", "/waitlist/signin", undefined, { email: ADA.email }, app)).status).toBe(500);
  });
});

describe("verification", () => {
  it("verifies the email and signs in through the emailed link", async () => {
    const { phone } = await join();
    const redeemed = await call("POST", "/waitlist/link", undefined, { token: linkToken(ctx.email.sent[0]!.text) }, ctx.app, phone);
    expect(redeemed.status).toBe(200);
    expect(redeemed.body.data).toMatchObject({ signedIn: true, member: { emailVerified: true } });
    phones.set(redeemed.body.data.token, phone);
    expect((await call("GET", "/waitlist/me", redeemed.body.data.token)).status).toBe(200);
  });

  it("rejects a tampered or expired link", async () => {
    await join();
    const token = linkToken(ctx.email.sent[0]!.text);
    const tampered = token.slice(0, -1) + (token.endsWith("a") ? "b" : "a");
    expect((await call("POST", "/waitlist/link", undefined, { token: tampered })).status).toBe(401);

    const later = buildApp({ ...ctx.deps, clock: () => new Date(Date.now() + 8 * 24 * 60 * 60 * 1000) });
    expect((await call("POST", "/waitlist/link", undefined, { token }, later)).status).toBe(401);
  });

  it("sends sign-in links only to members, and answers the same either way", async () => {
    await join();
    ctx.email.sent.length = 0;
    const stranger = await call("POST", "/waitlist/signin", undefined, { email: "nobody@example.ng" });
    expect(stranger.status).toBe(200);
    expect(ctx.email.sent).toHaveLength(0);

    // The welcome email was just sent, so the cooldown holds this one back.
    await call("POST", "/waitlist/signin", undefined, { email: "ada@example.ng" });
    expect(ctx.email.sent).toHaveLength(0);
    await ctx.db.update(waitlistMembers).set({ emailLinkSentAt: new Date(Date.now() - 120_000) });
    const member = await call("POST", "/waitlist/signin", undefined, { email: "ADA@example.ng" });
    expect(member.status).toBe(200);
    expect(ctx.email.sent).toHaveLength(1);
    expect(ctx.email.sent[0]?.subject).toMatch(/sign-in link/);
  });

  it("verifies the phone with a six-digit code and limits guesses", async () => {
    const { token } = await join();
    const sent = await call("POST", "/waitlist/me/phone/send", token);
    expect(sent.status).toBe(200);
    expect(ctx.sms.sent[0]?.to).toBe("+2348031234567");
    expect((await call("POST", "/waitlist/me/phone/send", token)).status).toBe(429);

    const wrong = lastCode() === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1) {
      expect((await call("POST", "/waitlist/me/phone/verify", token, { code: wrong })).status).toBe(400);
    }
    // Out of attempts: even the right code is refused until a new one is sent.
    expect((await call("POST", "/waitlist/me/phone/verify", token, { code: lastCode() })).status).toBe(400);

    await ctx.db.update(waitlistMembers).set({ otpSentAt: new Date(Date.now() - 60_000) });
    await call("POST", "/waitlist/me/phone/send", token);
    const ok = await call("POST", "/waitlist/me/phone/verify", token, { code: lastCode() });
    expect(ok.body.data.phoneVerified).toBe(true);
  });

  it("never stores the code or session token in the clear", async () => {
    const { token } = await join();
    await call("POST", "/waitlist/me/phone/send", token);
    const rows = JSON.stringify(await ctx.db.select().from(waitlistMembers));
    expect(rows).not.toContain(`"${lastCode()}"`);
    expect(rows).not.toContain(token);
  });
});

describe("notifications", () => {
  const staffToken = ([role]: string[]) => signInStaff(ctx, role as string);

  it("sends the launch message to everyone by email and push, exactly once", async () => {
    const ada = await join();
    await join({ fullName: "Ben Eze", email: "ben@example.ng", phone: "08055554444" });
    const cy = await join({ fullName: "Cy Udo", email: "cy@example.ng", phone: "08066665555" });

    const subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
    };
    expect((await call("POST", "/waitlist/me/push", ada.token, subscription)).body.data.pushDevices).toBe(1);
    await call("POST", "/waitlist/me/push", cy.token, { ...subscription, endpoint: "https://fcm.googleapis.com/fcm/send/gone" });
    ctx.push.gone.add("https://fcm.googleapis.com/fcm/send/gone");

    const admin = await staffToken(["operations_admin"]);
    const launchAt = new Date();
    // The 48-hour reminder is retired.
    expect((await call("POST", "/admin/waitlist/campaigns", admin, { template: "verify_reminder", audience: "all", launchAt })).status).toBe(400);
    const created = await call("POST", "/admin/waitlist/campaigns", admin, {
      template: "launch_day",
      audience: "all",
      launchAt: launchAt.toISOString(),
    });
    expect(created.status).toBe(201);

    ctx.email.sent.length = 0;
    await dispatchNotifications(ctx.deps, { emails: 50, pushes: 50 });

    expect(ctx.email.sent.map((message) => message.to).sort()).toEqual(["ada@example.ng", "ben@example.ng", "cy@example.ng"]);
    const toAda = ctx.email.sent.find((message) => message.to === "ada@example.ng")!;
    expect(toAda.subject).toBe("CreditPay is live");
    expect(toAda.text).not.toMatch(/[Cc]onfirm/);
    expect(toAda.unsubscribeUrl).toMatch(/\/api\/v1\/waitlist\/unsubscribe\?m=/);

    // The emailed button signs the member in.
    expect((await call("POST", "/waitlist/link", undefined, { token: linkToken(toAda.text) })).status).toBe(200);

    expect(ctx.push.sent).toHaveLength(1);
    expect(ctx.push.sent[0]?.notice.title).toBe("CreditPay is live");
    const [goneRow] = await ctx.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, "https://fcm.googleapis.com/fcm/send/gone"));
    expect(goneRow?.disabledAt).toBeTruthy();

    const [campaign] = await ctx.db.select().from(notificationCampaigns);
    expect(campaign?.status).toBe("SENT");

    await dispatchNotifications(ctx.deps, { emails: 50, pushes: 50 });
    expect(ctx.email.sent).toHaveLength(3);
    expect(ctx.push.sent).toHaveLength(1);

    const listed = await call("GET", "/admin/waitlist/campaigns", admin);
    expect(listed.body.data[0].deliveries).toMatchObject({ EMAIL: { SENT: 3 }, PUSH: { SENT: 1, SKIPPED: 1 } });
  });

  it("waits for the send time, can be cancelled, and retries failed email", async () => {
    await join();
    const admin = await staffToken(["super_admin"]);
    const launchAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const later = await call("POST", "/admin/waitlist/campaigns", admin, {
      template: "launch_day",
      audience: "all",
      launchAt: launchAt.toISOString(),
      sendAt: launchAt.toISOString(),
    });
    ctx.email.sent.length = 0;
    await dispatchNotifications(ctx.deps, { emails: 50, pushes: 50 });
    expect(ctx.email.sent).toHaveLength(0);
    expect((await call("POST", `/admin/waitlist/campaigns/${later.body.data.id}/cancel`, admin)).status).toBe(200);

    ctx.email.failFor.add("ada@example.ng");
    await call("POST", "/admin/waitlist/campaigns", admin, { template: "launch_day", audience: "all", launchAt: new Date().toISOString() });
    await dispatchNotifications(ctx.deps, { emails: 50, pushes: 50 });
    const [failed] = await ctx.db.select().from(notificationDeliveries);
    expect(failed).toMatchObject({ status: "PENDING", attempts: 1 });

    ctx.email.failFor.clear();
    await ctx.db.update(notificationDeliveries).set({ claimedAt: new Date(Date.now() - 11 * 60 * 1000) });
    await dispatchNotifications(ctx.deps, { emails: 50, pushes: 50 });
    expect(ctx.email.sent.map((message) => message.subject)).toEqual(["CreditPay is live"]);
  });

  it("honours the unsubscribe link", async () => {
    await join();
    const [member] = await ctx.db.select().from(waitlistMembers);
    const admin = await staffToken(["super_admin"]);
    await call("POST", "/admin/waitlist/campaigns", admin, { template: "launch_day", audience: "all", launchAt: new Date().toISOString() });
    ctx.email.sent.length = 0;
    await dispatchNotifications(ctx.deps, { emails: 50, pushes: 50 });
    const url = new URL(ctx.email.sent[0]!.unsubscribeUrl!);

    const bad = await ctx.app.request(`/api/v1/waitlist/unsubscribe?m=${member!.id}&s=00`, { method: "POST" });
    expect(bad.status).toBe(400);
    const page = await ctx.app.request(url.pathname + url.search);
    expect(await page.text()).toContain("<form method=\"post\">");
    const oneClick = await ctx.app.request(url.pathname + url.search, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
    });
    expect(oneClick.status).toBe(200);

    await call("POST", "/admin/waitlist/campaigns", admin, { template: "launch_day", audience: "all", launchAt: new Date().toISOString() });
    await dispatchNotifications(ctx.deps, { emails: 50, pushes: 50 });
    expect(ctx.email.sent).toHaveLength(1);
  });
});

describe("staff report", () => {
  it("groups members by location and lists top referrers for staff only", async () => {
    const ada = await join();
    await join({
      fullName: "Ben Eze",
      email: "ben@example.ng",
      phone: "08055554444",
      address: "5 Bodija Road, bodija, IBADAN, oyo",
      referralCode: ada.member.referralCode,
    });
    await join({ fullName: "Cy Udo", email: "cy@example.ng", phone: "08066665555", address: "2 Oke Ado Road, Oke Ado, Ogbomoso, Oyo State" });

    expect((await call("GET", "/admin/waitlist/summary", await signInStaff(ctx, "customer"))).status).toBe(403);
    expect((await call("GET", "/admin/waitlist/summary")).status).toBe(401);

    const support = await signInStaff(ctx, "customer_support");
    const summary = (await call("GET", "/admin/waitlist/summary", support)).body.data;
    expect(summary.totals).toMatchObject({ members: 3, referred: 1 });
    expect(summary.byState[0]).toMatchObject({ state: "Oyo", members: 3 });
    expect(summary.byCity[0]).toMatchObject({ state: "Oyo", city: "Ibadan", members: 2 });
    expect(summary.topReferrers[0]).toMatchObject({ name: "Ada Obi", joined: 1 });
    expect(summary.topReferrers[0].userId).toMatch(ID);

    // Support can read but not notify.
    const denied = await call("POST", "/admin/waitlist/campaigns", support, {
      template: "launch_day",
      audience: "all",
      launchAt: new Date().toISOString(),
    });
    expect(denied.status).toBe(403);
  });

  it("exports a CSV that spreadsheets cannot execute", async () => {
    await join({ address: "12 Ring Road, =HYPERLINK(1), Ibadan, Oyo" });
    const admin = await signInStaff(ctx, "super_admin");
    const response = await ctx.app.request("/api/v1/admin/waitlist/export.csv", { headers: { authorization: `Bearer ${admin}` } });
    expect(response.headers.get("content-type")).toMatch(/text\/csv/);
    const csv = await response.text();
    expect(csv.split("\r\n")[0]).toContain("joined_at,user_id,full_name,email,phone,location,state,city,area,salary_range,news_opt_in");
    expect(csv).toContain("ada@example.ng");
    expect(csv).toContain(",'=hyperlink(1),");
    expect(csv).toContain(",+2348031234567,");
  });
});

describe("staff sign-in", () => {
  it("locks the account after five wrong passwords", async () => {
    await signInStaff(ctx, "super_admin");
    const [row] = await ctx.db.select().from(staffUsersTable);
    const attempt = (password: string) => call("POST", "/staff/login", undefined, { email: row!.email, password });
    for (let i = 0; i < 5; i += 1) expect((await attempt("wrong password")).status).toBe(401);
    expect((await attempt("correct horse battery")).status).toBe(403);
    expect((await call("POST", "/staff/login", undefined, { email: "nobody@creditpay.test", password: "x" })).status).toBe(401);
  });
});

describe("install manifest", () => {
  it("opens the installed app with the referral code, and ignores junk", async () => {
    const withRef = await ctx.app.request("/api/v1/manifest.webmanifest?ref=7q4m2xk");
    expect(withRef.headers.get("content-type")).toMatch(/manifest\+json/);
    expect(((await withRef.json()) as { start_url: string }).start_url).toBe("/app?ref=7Q4M2XK");
    const junk = await ctx.app.request("/api/v1/manifest.webmanifest?ref=%22%3E%3Cscript%3E");
    expect(((await junk.json()) as { start_url: string }).start_url).toBe("/app");
  });
});

const ID = /^CP-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{2}$/;

describe("user IDs, referral codes and the leaderboard", () => {
  const person = (n: number, extra: object = {}) => ({
    fullName: `Person${n} Surname${n}`,
    email: `p${n}@example.ng`,
    phone: `0803000${String(n).padStart(4, "0")}`,
    ...extra,
  });

  it("gives every account a random User ID and a place in line, and emails the ID with the referral code", async () => {
    const first = await join();
    const second = await join(person(1));
    expect(first.member.userId).toMatch(ID);
    expect(second.member.userId).toMatch(ID);
    expect(first.member.userId).not.toBe(second.member.userId);
    expect(first.member).toMatchObject({ position: 1 });
    expect(second.member).toMatchObject({ position: 2, members: 2, placesPerInvite: 100 });
    expect(first.member.referralCode).toMatch(/^[0-9A-Z]{7}$/);
    const welcome = ctx.email.sent.find((mail) => mail.to === "p1@example.ng")!;
    expect(welcome.subject).toContain(second.member.userId);
    expect(welcome.text).toContain(second.member.referralCode);
  });

  it("credits a referral code typed into the form, and refuses one that doesn't exist", async () => {
    const ada = await join();
    const typed = await join(person(1, { referralCode: ada.member.referralCode.toLowerCase() }));
    expect(typed.member.userId).toMatch(ID);
    const view = await call("GET", "/waitlist/me", ada.token);
    expect(view.body.data.referrals.joined).toBe(1);

    const bad = await call("POST", "/waitlist", undefined, { ...ADA, ...person(2), referralCode: "ZZZZZZZ" }, ctx.app, await newDevice());
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.fields).toEqual(["referralCode"]);
  });

  it("ranks members by friends who joined, first to get there wins a tie", async () => {
    const ada = await join({ email: "oxford.ogy@gmail.com" });
    const ben = await join(person(1));
    let n = 10;
    // Ben's two friends join first, then Ada's two.
    for (const code of [ben.member.referralCode, ben.member.referralCode, ada.member.referralCode, ada.member.referralCode]) {
      await join(person((n += 1), { referralCode: code }));
    }

    const board = await call("GET", "/waitlist/me/leaderboard", ben.token);
    expect(board.status).toBe(200);
    expect(board.body.data.entries).toEqual([
      { rank: 1, userId: ben.member.userId, email: "p****@example.ng", invites: 2, you: true },
      { rank: 2, userId: ada.member.userId, email: "ox****gy@gmail.com", invites: 2, you: false },
    ]);
    expect(board.body.data).toMatchObject({ members: 6 });
    expect(board.body.data).not.toHaveProperty("pending");
    const adaBoard = await call("GET", "/waitlist/me/leaderboard", ada.token);
    expect(adaBoard.body.data.you).toMatchObject({ rank: 2, invites: 2 });
    expect((await call("GET", "/waitlist/me", ada.token)).body.data.referrals).toEqual({ joined: 2 });

    const newcomer = await join(person((n += 1)));
    const empty = await call("GET", "/waitlist/me/leaderboard", newcomer.token);
    expect(empty.body.data.you).toMatchObject({ rank: null, invites: 0, you: true, userId: newcomer.member.userId });
    expect(JSON.stringify(empty.body.data)).not.toContain("oxford");

    // Place in line: each invite moves people forward 100 places; nobody is ever without a place.
    expect(empty.body.data.position).toBe(7);
    expect((await call("GET", "/waitlist/me", ada.token)).body.data).toMatchObject({ position: 1, members: 7 });
    expect((await call("GET", "/waitlist/me", ben.token)).body.data.position).toBe(2);
  });

  it("finds members by their User ID for staff", async () => {
    const ada = await join();
    const staff = await signInStaff(ctx, "operations_admin");
    const found = await call("GET", `/admin/waitlist/members?q=${ada.member.userId.toLowerCase().replace(/-/g, "")}`, staff);
    expect(found.body.data.members.map((row: { userId: string }) => row.userId)).toEqual([ada.member.userId]);
  });

});

describe("salary range", () => {
  it("requires one of the six bands and reports it", async () => {
    const { salaryRange: _omit, ...noSalary } = ADA;
    const missing = await call("POST", "/waitlist", undefined, noSalary, ctx.app, await newDevice());
    expect(missing.status).toBe(400);
    const wrong = await call("POST", "/waitlist", undefined, { ...ADA, salaryRange: "lots" }, ctx.app, await newDevice());
    expect(wrong.status).toBe(400);

    await join();
    const [row] = await ctx.db.select().from(waitlistMembers);
    expect(row?.salaryRange).toBe("250k_500k");
    const reader = await signInStaff(ctx, "customer_support");
    const summary = await call("GET", "/admin/waitlist/summary", reader);
    expect(summary.body.data.bySalary).toEqual([{ salary: "250k_500k", members: 1 }]);
  });
});

describe("device lock", () => {
  it("keeps one account per phone", async () => {
    const { phone } = await join();
    const second = await call("POST", "/waitlist", undefined, { ...ADA, email: "two@example.ng", phone: "08077776666" }, ctx.app, phone);
    expect(second.status).toBe(409);
    expect(second.body.error.details.reason).toBe("device_taken");
  });

  it("refuses to join without a device signature, or with a forged or stale one", async () => {
    const bare = await ctx.app.request("/api/v1/waitlist", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(ADA),
    });
    expect(bare.status).toBe(401);

    const phone = await newDevice();
    const text = JSON.stringify(ADA);
    const signed = await phone.sign("POST", "/api/v1/waitlist", text);
    const tampered = await ctx.app.request("/api/v1/waitlist", {
      method: "POST",
      headers: { "content-type": "application/json", ...signed },
      body: JSON.stringify({ ...ADA, fullName: "Someone Else" }),
    });
    expect(tampered.status).toBe(401);

    const stale = await phone.sign("POST", "/api/v1/waitlist", text, Date.now() - 10 * 60 * 1000);
    const old = await ctx.app.request("/api/v1/waitlist", { method: "POST", headers: { "content-type": "application/json", ...stale }, body: text });
    expect(old.status).toBe(401);
  });

  it("won't let a copied session work on another phone", async () => {
    const { token } = await join();
    const elsewhere = await call("GET", "/waitlist/me", token, undefined, ctx.app, await newDevice());
    expect(elsewhere.status).toBe(403);
    expect(elsewhere.body.error.details.reason).toBe("other_device");
  });

  it("confirms the email from any device but signs in only on the registered phone", async () => {
    await join();
    const link = linkToken(ctx.email.sent[0]!.text);
    const laptop = await call("POST", "/waitlist/link", undefined, { token: link }, ctx.app, await newDevice());
    expect(laptop.status).toBe(200);
    expect(laptop.body.data).toEqual({ signedIn: false, emailVerified: true, reason: "other_device" });
    const [row] = await ctx.db.select().from(waitlistMembers);
    expect(row?.emailVerifiedAt).toBeTruthy();
  });

  it("lets staff release a lost phone, after which the new phone takes the slot", async () => {
    const { token, phone } = await join();
    const [member] = await ctx.db.select().from(waitlistMembers);
    const reader = await signInStaff(ctx, "customer_support");
    const found = await call("GET", "/admin/waitlist/members?q=ada@ex", reader);
    expect(found.body.data.members[0]).toMatchObject({ id: member!.id, device: { label: null } });

    // A reason is required, and the release is logged.
    expect((await call("POST", `/admin/waitlist/members/${member!.id}/release-device`, reader)).status).toBe(400);
    expect((await call("POST", `/admin/waitlist/members/${member!.id}/sign-in-link`, reader)).status).toBe(409);
    const released = await call("POST", `/admin/waitlist/members/${member!.id}/release-device`, reader, { reason: "lost_or_stolen", note: "Called from the account number" });
    expect(released.status).toBe(200);
    // With the phone freed, support can make a sign-in link to send on WhatsApp.
    const made = await call("POST", `/admin/waitlist/members/${member!.id}/sign-in-link`, reader);
    expect(made.body.data).toMatchObject({ phone: "+2348031234567", firstName: "Ada", link: expect.stringContaining("/app?link=") });
    const log = (await call("GET", "/admin/waitlist/activity", reader)).body.data;
    expect(log.map((row: { action: string }) => row.action)).toEqual(["signin_link.create", "device.release"]);
    expect(log[1]).toMatchObject({ target: member!.id, details: { reason: "lost_or_stolen", note: "Called from the account number" } });
    expect((await call("GET", "/waitlist/me", token, undefined, ctx.app, phone)).status).toBe(401);

    // A phone that already holds another account can't take it.
    const busy = await join({ fullName: "Ben Eze", email: "ben@example.ng", phone: "08055554444" });
    await call("POST", "/waitlist/signin", undefined, { email: "ada@example.ng" });
    await ctx.db.update(waitlistMembers).set({ emailLinkSentAt: null });
    await call("POST", "/waitlist/signin", undefined, { email: "ada@example.ng" });
    const link = linkToken(ctx.email.sent.filter((m) => m.to === "ada@example.ng").at(-1)!.text);
    const onBusy = await call("POST", "/waitlist/link", undefined, { token: link }, ctx.app, busy.phone);
    expect(onBusy.body.data.reason).toBe("device_taken");

    const newPhone = await newDevice();
    const moved = await call("POST", "/waitlist/link", undefined, { token: link }, ctx.app, newPhone);
    expect(moved.body.data.signedIn).toBe(true);
    phones.set(moved.body.data.token, newPhone);
    expect((await call("GET", "/waitlist/me", moved.body.data.token)).status).toBe(200);
    // The old phone is locked out for good.
    expect((await call("POST", "/waitlist/link", undefined, { token: link }, ctx.app, phone)).body.data.signedIn).toBe(false);
  });

  it("does not let support staff without the permission release devices", async () => {
    await join();
    const [member] = await ctx.db.select().from(waitlistMembers);
    const outsider = await signInStaff(ctx, "customer");
    expect((await call("POST", `/admin/waitlist/members/${member!.id}/release-device`, outsider)).status).toBe(403);
  });
});

describe("fraud checks and addresses", () => {
  it("refuses temporary email addresses", async () => {
    const result = await call("POST", "/waitlist", undefined, { ...ADA, email: "someone@mailinator.com" }, ctx.app, await newDevice());
    expect(result.status).toBe(400);
    expect(JSON.stringify(result.body)).toContain("Temporary email");
  });

  it("keeps a house number written with its own comma in the street, not the area", async () => {
    const joined = await join({ address: "12, Adeola Raji Street, Bodija, Ibadan, Oyo State." });
    expect(joined.member).toMatchObject({ area: "Bodija", city: "Ibadan", state: "Oyo" });
    const [row] = await ctx.db.select().from(waitlistMembers);
    expect(row?.address).toBe("Bodija, Ibadan, Oyo");
  });

  it("records the optional news consent separately, and lets the member change it", async () => {
    const joined = await join({ marketingOptIn: true });
    expect(joined.member.marketingOptIn).toBe(true);
    const off = await call("POST", "/waitlist/me/preferences", joined.token, { marketingOptIn: false });
    expect(off.body.data.marketingOptIn).toBe(false);
    const [row] = await ctx.db.select().from(waitlistMembers);
    expect(row?.marketingOptInAt).toBeInstanceOf(Date);
  });

  it("suggests addresses in Nigeria as people type, with area, city and state ready to save", async () => {
    const result = await call("GET", "/waitlist/address?q=allen%20avenue");
    expect(result.body.data[0]).toEqual({ label: "Allen Avenue, Oregun, Ikeja, Lagos", area: "Oregun", city: "Ikeja", state: "Lagos" });
    expect((await call("GET", "/waitlist/address?q=bodija")).body.data[0]).toMatchObject({ area: "Bodija", city: "Ibadan North", state: "Oyo" });
    expect((await call("GET", "/waitlist/address?q=ab")).body.data).toEqual([]);
  });

  it("shows the waiting count only from 500 members", async () => {
    await join();
    const result = await call("GET", "/waitlist/count");
    expect(result.body.data).toEqual({ count: null });
  });
});


describe("in-app notifications", () => {
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/ada-phone",
    keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
  };

  it("lists the welcome and friends who joined, and pushes to the inviter when a friend joins", async () => {
    const ada = await join();
    await call("POST", "/waitlist/me/push", ada.token, subscription);
    let list = (await call("GET", "/waitlist/me/notifications", ada.token)).body.data;
    expect(list.map((item: { kind: string }) => item.kind)).toEqual(["welcome"]);
    expect(list[0].body).toContain(ada.member.userId);

    expect(ctx.push.sent).toHaveLength(0);
    await join({ fullName: "Ben Eze", email: "ben@example.ng", phone: "08055554444", referralCode: ada.member.referralCode });

    expect(ctx.push.sent).toHaveLength(1);
    expect(ctx.push.sent[0]).toMatchObject({ notice: { title: expect.stringMatching(/moved up/), url: "/app?inbox=1" } });
    list = (await call("GET", "/waitlist/me/notifications", ada.token)).body.data;
    expect(list.map((item: { kind: string }) => item.kind).sort()).toEqual(["friend_joined", "welcome"]);
    // The inviter isn't told who joined.
    expect(JSON.stringify(list)).not.toContain("Ben");
  });

  it("is only for the signed-in member", async () => {
    expect((await call("GET", "/waitlist/me/notifications")).status).toBe(401);
  });
});

describe("address suggestions", () => {
  it("answers well-known areas from the built-in list, with or without a street", async () => {
    const { gazetteerSearch } = await import("../src/integrations/address/gazetteer");
    expect(gazetteerSearch("magodo")[0]).toEqual({ label: "Magodo, Kosofe, Lagos", area: "Magodo", city: "Kosofe", state: "Lagos" });
    expect(gazetteerSearch("Wuse 2")[0]?.area).toBe("Wuse 2");
    expect(gazetteerSearch("27 Allen Avenue, Ikeja")[0]?.label).toBe("Allen Avenue, Ikeja, Lagos");
    expect(gazetteerSearch("gra benin")[0]?.city).toBe("Benin City");
    expect(gazetteerSearch("zzzz")).toEqual([]);
    const quick = await call("GET", "/waitlist/address?q=festac&quick=1");
    expect(quick.body.data[0].area).toBe("Festac Town");
  });

  it("keeps a town or district's own name as the area", async () => {
    const { toSuggestions } = await import("../src/integrations/address/photon");
    expect(toSuggestions([{ type: "county", name: "Surulere", state: "Lagos" }])[0]).toMatchObject({ area: "Surulere", city: "Lagos", state: "Lagos" });
    expect(toSuggestions([{ type: "city", name: "Festac", county: "Amuwo Odofin", state: "Lagos" }])[0]).toMatchObject({
      area: "Festac",
      city: "Amuwo Odofin",
    });
    expect(toSuggestions([{ type: "street", name: "Allen Avenue", district: "Oregun", city: "Ikeja", state: "Lagos" }])[0]).toMatchObject({
      label: "Allen Avenue, Oregun, Ikeja, Lagos",
      area: "Oregun",
    });
  });
});

describe("share previews", () => {
  it("makes the preview image a full link, which WhatsApp needs", async () => {
    const { absoluteShareMeta } = await import("../src/lib/share-meta");
    const html = '<meta property="og:image" content="/og.jpg" /><meta name="twitter:image" content="/og.jpg" /><meta property="og:title" content="/x" />';
    expect(absoluteShareMeta(html, "https://creditpay.test/")).toBe(
      '<meta property="og:image" content="https://creditpay.test/og.jpg" /><meta name="twitter:image" content="https://creditpay.test/og.jpg" /><meta property="og:title" content="/x" />',
    );
  });
});

describe("admin safety", () => {
  it("logs exports, previews a message with recipient counts, and never counts emails it can't send", async () => {
    await join();
    const admin = await signInStaff(ctx, "super_admin");
    const csv = await ctx.app.request("/api/v1/admin/waitlist/export.csv", { headers: { authorization: `Bearer ${admin}` } });
    expect(csv.headers.get("x-robots-tag")).toMatch(/noindex/);
    const [entry] = (await call("GET", "/admin/waitlist/activity", admin)).body.data;
    expect(entry).toMatchObject({ action: "export", details: { rows: 1 } });

    const launchAt = new Date(Date.now() + 96 * 60 * 60 * 1000).toISOString();
    const preview = (await call("GET", `/admin/waitlist/campaigns/preview?template=launch_day&launchAt=${encodeURIComponent(launchAt)}`, admin)).body.data;
    expect(preview).toMatchObject({ members: 1, email: { recipients: 1, subject: "CreditPay is live" }, push: { recipients: 0 } });

    // A live site with no email service: email is "off" in the preview and gets no delivery rows.
    const prod = buildApp({ ...ctx.deps, config: { ...ctx.deps.config, environment: "production" } });
    const offPreview = (await call("GET", `/admin/waitlist/campaigns/preview?template=launch_day&launchAt=${encodeURIComponent(launchAt)}`, admin, undefined, prod)).body.data;
    expect(offPreview.email).toBeNull();
    expect((await call("GET", "/waitlist/config", undefined, undefined, prod)).body.data.emailEnabled).toBe(false);
    const prodDeps = { ...ctx.deps, config: { ...ctx.deps.config, environment: "production" as const } };
    expect((await call("POST", "/admin/waitlist/campaigns", admin, { template: "launch_day", audience: "all", launchAt }, prod)).status).toBe(201);
    ctx.email.sent.length = 0;
    await dispatchNotifications(prodDeps, { emails: 50, pushes: 50 });
    expect(ctx.email.sent).toHaveLength(0);
    expect(await ctx.db.select().from(notificationDeliveries)).toHaveLength(0);
    expect((await call("GET", "/admin/waitlist/activity", admin)).body.data[0]).toMatchObject({ action: "campaign.create", details: { template: "launch_day" } });
  });
});

describe("admin members list and custom messages", () => {
  it("lists every member newest first, and narrows with a search", async () => {
    await join();
    await join({ fullName: "Ben Eze", email: "ben@example.ng", phone: "08055554444" });
    const admin = await signInStaff(ctx, "super_admin");
    const all = (await call("GET", "/admin/waitlist/members", admin)).body.data;
    expect(all).toMatchObject({ total: 2, page: 1 });
    expect(all.members).toHaveLength(2);
    expect(all.members[0].fullName).toBe("Ben Eze");
    const some = (await call("GET", "/admin/waitlist/members?q=ben@", admin)).body.data;
    expect(some.total).toBe(1);
    expect(some.members[0].fullName).toBe("Ben Eze");
  });

  it("sends a custom message: needs a title and text, previews them, and shows in every member's inbox", async () => {
    const { token, phone } = await join();
    const admin = await signInStaff(ctx, "super_admin");
    expect((await call("POST", "/admin/waitlist/campaigns", admin, { template: "custom", audience: "all", title: "Hi" })).status).toBe(400);

    const words = { title: "Early access opens Friday", body: "Members at the front of the line get in first." };
    const preview = (await call("GET", `/admin/waitlist/campaigns/preview?template=custom&title=${encodeURIComponent(words.title)}&body=${encodeURIComponent(words.body)}`, admin)).body.data;
    expect(preview.push).toMatchObject({ ...words, recipients: 0 });
    expect(preview.email).toMatchObject({ subject: words.title, text: expect.stringContaining(words.body) });

    expect((await call("POST", "/admin/waitlist/campaigns", admin, { template: "custom", audience: "all", ...words })).status).toBe(201);
    await dispatchNotifications(ctx.deps, { emails: 50, pushes: 50 });
    const email = ctx.email.sent.at(-1)!;
    expect(email.subject).toBe(words.title);
    // No push subscription, but the message still waits in the app.
    const inbox = (await call("GET", "/waitlist/me/notifications", token, undefined, ctx.app, phone)).body.data;
    expect(inbox[0]).toMatchObject({ kind: "announcement", ...words });
  });
});

describe("fingerprint sign-in (passkeys)", () => {
  const APP_ORIGIN = "https://app.creditpay.test";
  const clientData = (type: string, challenge: string, origin = APP_ORIGIN) =>
    Buffer.from(JSON.stringify({ type, challenge, origin })).toString("base64url");

  async function turnOn(token: string, credentialId = "cred-ada") {
    const options = await call("POST", "/waitlist/me/passkey/options", token);
    expect(options.status).toBe(200);
    expect(options.body.data.rp).toEqual({ name: "CreditPay", id: "creditpay.test" });
    expect(options.body.data.authenticatorSelection.userVerification).toBe("required");
    const response = {
      id: credentialId,
      rawId: credentialId,
      type: "public-key",
      response: { clientDataJSON: clientData("webauthn.create", options.body.data.challenge), attestationObject: "good" },
      clientExtensionResults: {},
    };
    return call("POST", "/waitlist/me/passkey", token, { response });
  }

  async function signInWith(phone: TestDevice, credentialId = "cred-ada", tweak: { signature?: string; origin?: string; challenge?: string } = {}) {
    const options = await call("POST", "/waitlist/passkey/options", undefined, undefined, ctx.app, phone);
    expect(options.status).toBe(200);
    const response = {
      id: credentialId,
      rawId: credentialId,
      type: "public-key",
      response: {
        clientDataJSON: clientData("webauthn.get", tweak.challenge ?? options.body.data.challenge, tweak.origin),
        authenticatorData: "x",
        signature: tweak.signature ?? "good",
      },
      clientExtensionResults: {},
    };
    const result = await call("POST", "/waitlist/passkey/signin", undefined, { response }, ctx.app, phone);
    if (result.status === 200) phones.set(result.body.data.token, phone);
    return result;
  }

  it("lets a member turn it on, then sign back in after reinstalling, keeping their place", async () => {
    const { token, member } = await join();
    const on = await turnOn(token);
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(on.body.data.passkeys).toBe(1);

    // Reinstalling wipes the app's storage: a new phone key, no session.
    const reinstalled = await newDevice();
    const back = await signInWith(reinstalled);
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.data.member.userId).toBe(member.userId);
    expect(back.body.data.member.position).toBe(member.position);

    const me = await call("GET", "/waitlist/me", back.body.data.token);
    expect(me.status).toBe(200);
    // The old install is signed out: one phone at a time.
    const old = await call("GET", "/waitlist/me", token);
    expect(old.status).toBe(401);
  });

  it("refuses a bad signature, a wrong website, a made-up challenge and an unknown passkey", async () => {
    const { token } = await join();
    await turnOn(token);
    const phone = await newDevice();
    expect((await signInWith(phone, "cred-ada", { signature: "bad" })).status).toBe(401);
    expect((await signInWith(phone, "cred-ada", { origin: "https://creditpay.evil.test" })).status).toBe(401);
    expect((await signInWith(phone, "cred-ada", { challenge: Buffer.from("login.-.9999999999999.x.y").toString("base64url") })).status).toBe(401);
    expect((await signInWith(phone, "cred-nobody")).status).toBe(401);
  });

  it("won't reuse a turn-on challenge for another account", async () => {
    const ada = await join();
    const bola = await join({ email: "bola@example.ng", phone: "08055554444" });
    const options = await call("POST", "/waitlist/me/passkey/options", ada.token);
    const response = {
      id: "cred-x",
      rawId: "cred-x",
      type: "public-key",
      response: { clientDataJSON: clientData("webauthn.create", options.body.data.challenge), attestationObject: "good" },
      clientExtensionResults: {},
    };
    expect((await call("POST", "/waitlist/me/passkey", bola.token, { response })).status).toBe(401);
  });

  it("won't move an account onto a phone that already holds another account", async () => {
    const ada = await join();
    await turnOn(ada.token);
    const bola = await join({ email: "bola@example.ng", phone: "08055554444" });
    const result = await signInWith(bola.phone);
    expect(result.status).toBe(403);
    expect(result.body.error.details.reason).toBe("device_taken");
  });

  it("signs straight in on the same phone without moving anything", async () => {
    const { token, phone } = await join();
    await turnOn(token);
    const again = await signInWith(phone);
    expect(again.status).toBe(200);
    // Same phone, so the earlier session still works.
    expect((await call("GET", "/waitlist/me", token)).status).toBe(200);
  });
});

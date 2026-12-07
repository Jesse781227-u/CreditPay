import { sql } from "drizzle-orm";
import { type AnySQLiteColumn, index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

/** Milliseconds since the epoch, read back as Date. */
const time = (name: string) => integer(name, { mode: "timestamp_ms" });
const now = sql`(cast(unixepoch('subsec') * 1000 as integer))`;
const uuid = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());

/**
 * Pre-launch waitlist. Lives in its own D1 database, apart from the financial core:
 * joining proves nothing about identity and never grants credit or a CreditPay account.
 */
export const waitlistMembers = sqliteTable(
  "waitlist_members",
  {
    id: uuid(),
    /** Short public code used in referral links, e.g. 7Q4M2XK. */
    referralCode: text("referral_code").notNull().unique(),
    /** Order of joining, 1, 2, 3... Internal: sets the starting place in line. Never shown. */
    memberNo: integer("member_no").unique(),
    /** The User ID members see, e.g. CP-7Q4K-2M. Random, so it says nothing about how many have joined. */
    publicId: text("public_id").unique(),
    referredById: text("referred_by_id").references((): AnySQLiteColumn => waitlistMembers.id, { onDelete: "set null" }),
    fullName: text("full_name").notNull(),
    email: text("email").notNull().unique(),
    phone: text("phone").notNull().unique(),
    /** Exactly as typed in the designer's "Home Address" field. */
    address: text("address").notNull(),
    /** Parsed from the address for the location report. State is one of the 36 states or FCT. */
    state: text("state").notNull(),
    city: text("city").notNull(),
    area: text("area").notNull(),
    /** Monthly take-home band, one of SALARY_RANGES in @creditpay/shared. */
    salaryRange: text("salary_range").notNull().default("unknown"),
    /** Where Cloudflare placed the sign-up request. A cross-check, not the source of truth. */
    geoCountry: text("geo_country"),
    geoRegion: text("geo_region"),
    geoCity: text("geo_city"),
    /** Optional, separate from the required consent: other news and offers. */
    marketingOptIn: integer("marketing_opt_in", { mode: "boolean" }).notNull().default(false),
    marketingOptInAt: time("marketing_opt_in_at"),
    consentVersion: text("consent_version").notNull(),
    consentAcceptedAt: time("consent_accepted_at").notNull(),
    ip: text("ip"),
    emailVerifiedAt: time("email_verified_at"),
    phoneVerifiedAt: time("phone_verified_at"),
    /**
     * Emailed sign-in links are signed, not stored, so a bulk send needs no write per
     * member. These two only throttle on-demand sends.
     */
    emailLinkSentAt: time("email_link_sent_at"),
    emailLinkSends: integer("email_link_sends").notNull().default(0),
    otpHash: text("otp_hash"),
    otpExpiresAt: time("otp_expires_at"),
    otpSentAt: time("otp_sent_at"),
    otpSends: integer("otp_sends").notNull().default(0),
    otpAttempts: integer("otp_attempts").notNull().default(0),
    emailOptOutAt: time("email_opt_out_at"),
    /**
     * The one phone (or browser) this account lives on: the public half of a signing key the
     * app created there and can't export. Unique, so a device holds one account. Staff can clear it
     * when a member changes phone.
     */
    deviceKey: text("device_key").unique(),
    deviceBoundAt: time("device_bound_at"),
    deviceAgent: text("device_agent"),
    createdAt: time("created_at").notNull().default(now),
  },
  (table) => [
    index("waitlist_members_referred_by_idx").on(table.referredById),
    index("waitlist_members_state_city_idx").on(table.state, table.city),
    index("waitlist_members_ip_created_idx").on(table.ip, table.createdAt),
    index("waitlist_members_created_idx").on(table.createdAt),
  ],
);

/** A browser or installed PWA signed in as a member. Only the hash is stored. */
export const waitlistSessions = sqliteTable(
  "waitlist_sessions",
  {
    id: uuid(),
    memberId: text("member_id")
      .notNull()
      .references(() => waitlistMembers.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: time("expires_at").notNull(),
    createdAt: time("created_at").notNull().default(now),
  },
  (table) => [index("waitlist_sessions_member_idx").on(table.memberId)],
);

/**
 * Passkeys for fingerprint/face sign-in. The private key stays on the phone (synced to the member's
 * Google or Apple account, so it outlives an uninstall); this holds the public half. Id is the
 * credential id, base64url.
 */
export const memberPasskeys = sqliteTable(
  "member_passkeys",
  {
    id: text("id").primaryKey(),
    memberId: text("member_id")
      .notNull()
      .references(() => waitlistMembers.id, { onDelete: "cascade" }),
    publicKey: text("public_key").notNull(),
    counter: integer("counter").notNull().default(0),
    /** JSON array, as the browser reported it. */
    transports: text("transports"),
    deviceAgent: text("device_agent"),
    createdAt: time("created_at").notNull().default(now),
    lastUsedAt: time("last_used_at"),
  },
  (table) => [index("member_passkeys_member_idx").on(table.memberId)],
);

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: uuid(),
    memberId: text("member_id")
      .notNull()
      .references(() => waitlistMembers.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    /** Set when the push service says the subscription is gone (404/410). */
    disabledAt: time("disabled_at"),
    createdAt: time("created_at").notNull().default(now),
  },
  (table) => [index("push_subscriptions_member_idx").on(table.memberId)],
);

/** Staff who can open /admin. Separate from the financial app's users on purpose. */
export const staffUsers = sqliteTable("staff_users", {
  id: uuid(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** super_admin | operations_admin | customer_support (see ROLE_PERMISSIONS) */
  role: text("role").notNull(),
  failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
  lockedUntil: time("locked_until"),
  createdAt: time("created_at").notNull().default(now),
});

export const staffSessions = sqliteTable(
  "staff_sessions",
  {
    id: uuid(),
    staffId: text("staff_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: time("expires_at").notNull(),
    createdAt: time("created_at").notNull().default(now),
  },
  (table) => [index("staff_sessions_staff_idx").on(table.staffId)],
);

/**
 * A message to many members, sent by the cron worker once `send_at` passes.
 * `template` names copy kept in code; `launch_at` fills in the launch date.
 */
export const notificationCampaigns = sqliteTable(
  "notification_campaigns",
  {
    id: uuid(),
    template: text("template").notNull(),
    /** all | unverified */
    audience: text("audience").notNull(),
    launchAt: time("launch_at").notNull(),
    sendAt: time("send_at").notNull(),
    /** A custom message's title and text (template "custom"); null for the fixed messages. */
    title: text("title"),
    body: text("body"),
    /** SCHEDULED -> SENDING -> SENT, or CANCELLED before sending starts */
    status: text("status").notNull().default("SCHEDULED"),
    createdById: text("created_by_id").references(() => staffUsers.id, { onDelete: "set null" }),
    startedAt: time("started_at"),
    completedAt: time("completed_at"),
    createdAt: time("created_at").notNull().default(now),
  },
  (table) => [index("notification_campaigns_status_send_idx").on(table.status, table.sendAt)],
);

/** One row per member per channel per campaign, so a retry never double-sends. */
export const notificationDeliveries = sqliteTable(
  "notification_deliveries",
  {
    id: uuid(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => notificationCampaigns.id, { onDelete: "cascade" }),
    memberId: text("member_id")
      .notNull()
      .references(() => waitlistMembers.id, { onDelete: "cascade" }),
    /** EMAIL | PUSH */
    channel: text("channel").notNull(),
    /** PENDING -> SENT | FAILED | SKIPPED */
    status: text("status").notNull().default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    claimedAt: time("claimed_at"),
    sentAt: time("sent_at"),
    createdAt: time("created_at").notNull().default(now),
  },
  (table) => [
    unique("notification_deliveries_once").on(table.campaignId, table.memberId, table.channel),
    index("notification_deliveries_pending_idx").on(table.status, table.channel, table.createdAt),
  ],
);

/** Who did what in /admin: exports, sends, cancels, phone releases, sign-in links. Never updated. */
export const staffActivity = sqliteTable(
  "staff_activity",
  {
    id: uuid(),
    staffId: text("staff_id").references(() => staffUsers.id, { onDelete: "set null" }),
    /** Kept as written, so the log still reads right if the staff account is later removed. */
    staffEmail: text("staff_email").notNull(),
    /** export | campaign.create | campaign.cancel | device.release | signin_link.create */
    action: text("action").notNull(),
    /** A member or campaign id, where there is one. */
    target: text("target"),
    /** JSON with the specifics: row count, reason, audience. */
    details: text("details"),
    ip: text("ip"),
    createdAt: time("created_at").notNull().default(now),
  },
  (table) => [index("staff_activity_created_idx").on(table.createdAt)],
);

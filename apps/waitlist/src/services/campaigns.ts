import { and, count, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { DomainError, type CampaignTemplate } from "@creditpay/shared";
import type { Deps } from "../config";
import { chunks } from "../db/client";
import { notificationCampaigns, notificationDeliveries, pushSubscriptions } from "../db/schema";
import { campaignEmail, campaignPush } from "./messages";
import { emailLive, membersById, now, signInLink, toRecipient, unsubscribeLink } from "./waitlist";

type Campaign = typeof notificationCampaigns.$inferSelect;
type Delivery = typeof notificationDeliveries.$inferSelect;

const CLAIM_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_DELIVERY_ATTEMPTS = 4;

export async function createCampaign(
  deps: Deps,
  input: { template: CampaignTemplate; audience: "all"; launchAt?: Date; sendAt?: Date; title?: string; body?: string },
  staffId: string,
) {
  const at = now(deps);
  const custom = input.template === "custom";
  // A custom message has no launch date of its own; its send time stands in.
  const launchAt = custom ? (input.sendAt ?? at) : input.launchAt!;
  if (!custom && launchAt.getTime() < at.getTime() - 24 * 60 * 60 * 1000) {
    throw new DomainError("VALIDATION_FAILED", "The launch date is in the past", { fields: ["launchAt"] });
  }
  const [row] = await deps.db
    .insert(notificationCampaigns)
    .values({
      template: input.template,
      audience: input.audience,
      launchAt,
      title: custom ? input.title! : null,
      body: custom ? input.body! : null,
      sendAt: input.sendAt ?? at,
      createdById: staffId,
      createdAt: at,
    })
    .returning();
  return row;
}

export async function listCampaigns(deps: Deps) {
  const campaigns = await deps.db.select().from(notificationCampaigns).orderBy(desc(notificationCampaigns.createdAt)).limit(50);
  if (campaigns.length === 0) return [];
  const tallies = await deps.db
    .select({
      campaignId: notificationDeliveries.campaignId,
      channel: notificationDeliveries.channel,
      status: notificationDeliveries.status,
      n: count(),
    })
    .from(notificationDeliveries)
    .where(inArray(notificationDeliveries.campaignId, campaigns.map((campaign) => campaign.id)))
    .groupBy(notificationDeliveries.campaignId, notificationDeliveries.channel, notificationDeliveries.status);
  return campaigns.map((campaign) => {
    const deliveries: Record<string, Record<string, number>> = {};
    for (const tally of tallies.filter((row) => row.campaignId === campaign.id)) {
      (deliveries[tally.channel] ??= {})[tally.status] = Number(tally.n);
    }
    return { ...campaign, deliveries };
  });
}

export async function cancelCampaign(deps: Deps, id: string) {
  const [row] = await deps.db
    .update(notificationCampaigns)
    .set({ status: "CANCELLED", completedAt: now(deps) })
    .where(and(eq(notificationCampaigns.id, id), eq(notificationCampaigns.status, "SCHEDULED")))
    .returning();
  if (!row) throw new DomainError("INVALID_TRANSITION", "Only a message that has not started can be cancelled");
  return row;
}

/** Turns due campaigns into one delivery row per member and channel. Idempotent. */
async function startDueCampaigns(deps: Deps): Promise<void> {
  const at = now(deps);
  const due = await deps.db
    .select()
    .from(notificationCampaigns)
    .where(and(eq(notificationCampaigns.status, "SCHEDULED"), lt(notificationCampaigns.sendAt, new Date(at.getTime() + 1000))));
  const d1 = deps.db.$client;
  for (const campaign of due) {
    // Everyone on the list. ("unverified" was an audience while emails needed confirming.)
    const audience = "";
    const stamp = at.getTime();
    // No email service: no email rows, so nothing is counted as sent that never left.
    const emails = emailLive(deps)
      ? [
          d1
            .prepare(
              `insert into notification_deliveries (id, campaign_id, member_id, channel, created_at)
               select lower(hex(randomblob(16))), ?1, m.id, 'EMAIL', ?2 from waitlist_members m
               where m.email_opt_out_at is null ${audience}
               on conflict do nothing`,
            )
            .bind(campaign.id, stamp),
        ]
      : [];
    // One batch is one D1 transaction: the rows and the status change land together.
    await d1.batch([
      ...emails,
      d1
        .prepare(
          `insert into notification_deliveries (id, campaign_id, member_id, channel, created_at)
           select lower(hex(randomblob(16))), ?1, m.id, 'PUSH', ?2 from waitlist_members m
           where exists (select 1 from push_subscriptions s where s.member_id = m.id and s.disabled_at is null) ${audience}
           on conflict do nothing`,
        )
        .bind(campaign.id, stamp),
      d1
        .prepare("update notification_campaigns set status = 'SENDING', started_at = ?2 where id = ?1 and status = 'SCHEDULED'")
        .bind(campaign.id, stamp),
    ]);
  }
}

/** SQLite runs one statement at a time, so a single UPDATE ... RETURNING is an atomic claim. */
async function claim(deps: Deps, channel: "EMAIL" | "PUSH", limit: number): Promise<Delivery[]> {
  if (limit <= 0) return [];
  const at = now(deps).getTime();
  const rows = await deps.db.all<Record<string, unknown>>(sql`
    update notification_deliveries
    set claimed_at = ${at}, attempts = attempts + 1
    where id in (
      select id from notification_deliveries
      where status = 'PENDING' and channel = ${channel}
        and (claimed_at is null or claimed_at < ${at - CLAIM_TIMEOUT_MS})
      order by created_at
      limit ${limit}
    )
    returning id, campaign_id, member_id, channel, status, attempts`);
  return rows.map((row) => ({
    id: String(row.id),
    campaignId: String(row.campaign_id),
    memberId: String(row.member_id),
    channel: String(row.channel),
    status: String(row.status),
    attempts: Number(row.attempts),
    lastError: null,
    claimedAt: new Date(at),
    sentAt: null,
    createdAt: new Date(at),
  }));
}

type Outcome = { status: "SENT" | "SKIPPED" } | { error: string };

/** Writes many results as one D1 batch. */
async function settleAll(deps: Deps, results: { delivery: Delivery; outcome: Outcome }[]): Promise<void> {
  if (results.length === 0) return;
  const at = now(deps);
  const statements = results.map(({ delivery, outcome }) =>
    "status" in outcome
      ? deps.db
          .update(notificationDeliveries)
          .set({ status: outcome.status, sentAt: outcome.status === "SENT" ? at : null, lastError: null })
          .where(eq(notificationDeliveries.id, delivery.id))
      : // Stays claimed, so the next try waits for the claim timeout, unless out of attempts.
        deps.db
          .update(notificationDeliveries)
          .set({
            status: delivery.attempts >= MAX_DELIVERY_ATTEMPTS ? "FAILED" : "PENDING",
            lastError: outcome.error.slice(0, 500),
          })
          .where(eq(notificationDeliveries.id, delivery.id)),
  );
  for (const part of chunks(statements, 50)) {
    await deps.db.batch(part as [(typeof part)[number], ...(typeof part)[number][]]);
  }
}

async function campaignsById(deps: Deps, ids: string[]): Promise<Map<string, Campaign>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await deps.db.select().from(notificationCampaigns).where(inArray(notificationCampaigns.id, unique));
  return new Map(rows.map((row) => [row.id, row]));
}

export interface DispatchLimits {
  emails: number;
  pushes: number;
  /** Pause between email batches, to stay under the email API's rate limit. */
  pauseMs?: number;
}

/** The cron entry point. Safe to run concurrently and to re-run. */
export async function dispatchNotifications(
  deps: Deps,
  limits: DispatchLimits = { emails: 400, pushes: 300, pauseMs: 600 },
): Promise<{ emails: number; pushes: number }> {
  await startDueCampaigns(deps);
  let emailsSent = 0;
  let pushesSent = 0;

  // Email, in provider-sized batches.
  const emailDeliveries = await claim(deps, "EMAIL", limits.emails);
  const emailMembers = await membersById(deps, emailDeliveries.map((d) => d.memberId));
  const emailCampaigns = await campaignsById(deps, emailDeliveries.map((d) => d.campaignId));
  for (let offset = 0; offset < emailDeliveries.length; offset += deps.email.batchSize) {
    const results: { delivery: Delivery; outcome: Outcome }[] = [];
    const ready: { delivery: Delivery; message: ReturnType<typeof campaignEmail> }[] = [];
    for (const delivery of emailDeliveries.slice(offset, offset + deps.email.batchSize)) {
      const member = emailMembers.get(delivery.memberId);
      const campaign = emailCampaigns.get(delivery.campaignId);
      if (!member || !campaign || campaign.status === "CANCELLED" || member.emailOptOutAt) {
        results.push({ delivery, outcome: { status: "SKIPPED" } });
        continue;
      }
      ready.push({
        delivery,
        message: campaignEmail(
          deps.config.publicUrl,
          campaign.template as CampaignTemplate,
          campaign.launchAt,
          toRecipient(deps, member),
          await signInLink(deps, member),
          await unsubscribeLink(deps, member.id),
          campaign,
        ),
      });
    }
    if (ready.length > 0) {
      if (offset > 0 && limits.pauseMs) await new Promise((resolve) => setTimeout(resolve, limits.pauseMs));
      const sent = await deps.email.send(ready.map((item) => item.message));
      ready.forEach((item, index) => {
        const result = sent[index];
        if (result?.ok) emailsSent += 1;
        results.push({ delivery: item.delivery, outcome: result?.ok ? { status: "SENT" } : { error: result?.error ?? "no result" } });
      });
    }
    await settleAll(deps, results);
  }

  // Push, one request per device.
  const pushDeliveries = await claim(deps, "PUSH", limits.pushes);
  const pushMembers = await membersById(deps, pushDeliveries.map((d) => d.memberId));
  const pushCampaigns = await campaignsById(deps, pushDeliveries.map((d) => d.campaignId));
  const devices: (typeof pushSubscriptions.$inferSelect)[] = [];
  for (const part of chunks([...pushMembers.keys()])) {
    devices.push(
      ...(await deps.db
        .select()
        .from(pushSubscriptions)
        .where(and(inArray(pushSubscriptions.memberId, part), isNull(pushSubscriptions.disabledAt)))),
    );
  }
  const pushResults: { delivery: Delivery; outcome: Outcome }[] = [];
  const gone: string[] = [];
  for (const delivery of pushDeliveries) {
    const member = pushMembers.get(delivery.memberId);
    const campaign = pushCampaigns.get(delivery.campaignId);
    const mine = devices.filter((row) => row.memberId === delivery.memberId);
    if (!member || !campaign || campaign.status === "CANCELLED" || mine.length === 0) {
      pushResults.push({ delivery, outcome: { status: "SKIPPED" } });
      continue;
    }
    const notice = campaignPush(campaign.template as CampaignTemplate, campaign.launchAt, toRecipient(deps, member), campaign);
    const outcomes = await Promise.all(mine.map((device) => deps.push.send(device, notice)));
    mine.forEach((device, index) => {
      if (outcomes[index]?.outcome === "gone") gone.push(device.id);
    });
    if (outcomes.some((outcome) => outcome.outcome === "sent")) {
      pushesSent += 1;
      pushResults.push({ delivery, outcome: { status: "SENT" } });
    } else if (outcomes.every((outcome) => outcome.outcome === "gone")) {
      pushResults.push({ delivery, outcome: { status: "SKIPPED" } });
    } else {
      pushResults.push({
        delivery,
        outcome: { error: outcomes.map((outcome) => outcome.error).filter(Boolean).join("; ") || "push failed" },
      });
    }
  }
  for (const part of chunks(gone)) {
    await deps.db.update(pushSubscriptions).set({ disabledAt: now(deps) }).where(inArray(pushSubscriptions.id, part));
  }
  await settleAll(deps, pushResults);

  // A campaign is finished when nothing is left to send.
  await deps.db.run(sql`
    update notification_campaigns set status = 'SENT', completed_at = ${now(deps).getTime()}
    where status = 'SENDING'
      and not exists (select 1 from notification_deliveries d where d.campaign_id = notification_campaigns.id and d.status = 'PENDING')`);

  return { emails: emailsSent, pushes: pushesSent };
}

/**
 * What a campaign would send, to whom, before staff commit to it: the email and push as one member
 * would get them (with placeholder details), and how many members each channel reaches right now.
 */
export async function previewCampaign(deps: Deps, template: CampaignTemplate, launchAt: Date, custom?: { title: string; body: string }) {
  const [counts] = await deps.db.all<{ members: number; email: number; push: number }>(sql`
    select count(*) as members,
           count(*) filter (where email_opt_out_at is null) as email,
           (select count(distinct member_id) from push_subscriptions where disabled_at is null) as push
    from waitlist_members`);
  const sample = {
    firstName: "Ada",
    email: "ada@example.com",
    emailVerified: false,
    phoneVerified: false,
    referralLink: `${deps.config.publicUrl}/?ref=ABC1234`,
  };
  const live = emailLive(deps);
  const email = campaignEmail(deps.config.publicUrl, template, launchAt, sample, `${deps.config.publicUrl}/app`, `${deps.config.publicUrl}/unsubscribe`, custom);
  return {
    members: Number(counts?.members ?? 0),
    email: live ? { recipients: Number(counts?.email ?? 0), subject: email.subject, text: email.text } : null,
    push: { recipients: Number(counts?.push ?? 0), ...campaignPush(template, launchAt, sample, custom) },
  };
}

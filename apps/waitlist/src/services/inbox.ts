import { and, desc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import { PLACES_PER_INVITE, type CampaignTemplate } from "@creditpay/shared";
import type { Deps } from "../config";
import { notificationCampaigns, pushSubscriptions, waitlistMembers } from "../db/schema";
import type { PushNotice } from "../integrations/push/sender";
import { campaignPush } from "./messages";
import { toRecipient, userId, type Member } from "./waitlist";

/** One entry in the member's in-app notifications. Built from what already happened; nothing extra is stored. */
export interface InboxItem {
  id: string;
  kind: "welcome" | "friend_joined" | "announcement";
  title: string;
  body: string;
  at: string;
}

const LIMIT = 40;

export async function memberNotifications(deps: Deps, member: Member): Promise<InboxItem[]> {
  const items: InboxItem[] = [
    {
      id: `welcome-${member.id}`,
      kind: "welcome",
      title: "You're on the list",
      body: `Your User ID is ${userId(member.publicId)}. Invite friends to move up the line.`,
      at: member.createdAt.toISOString(),
    },
  ];
  // Friends who used this member's invite. Names stay private: the referrer only learns that someone joined.
  const friends = await deps.db
    .select({ id: waitlistMembers.id, createdAt: waitlistMembers.createdAt })
    .from(waitlistMembers)
    .where(eq(waitlistMembers.referredById, member.id))
    .orderBy(desc(waitlistMembers.createdAt))
    .limit(LIMIT);
  for (const friend of friends) {
    items.push({
      id: `friend-joined-${friend.id}`,
      kind: "friend_joined",
      title: `You moved up ${PLACES_PER_INVITE} places`,
      body: "A friend joined with your invite.",
      at: friend.createdAt.toISOString(),
    });
  }

  // Announcements staff sent from /admin to everyone on the list. They show here whether or not the
  // member has push on (email is optional), for anyone who had joined when sending started.
  const sent = await deps.db
    .select({
      id: notificationCampaigns.id,
      template: notificationCampaigns.template,
      launchAt: notificationCampaigns.launchAt,
      startedAt: notificationCampaigns.startedAt,
      title: notificationCampaigns.title,
      body: notificationCampaigns.body,
    })
    .from(notificationCampaigns)
    .where(
      and(
        isNotNull(notificationCampaigns.startedAt),
        inArray(notificationCampaigns.status, ["SENDING", "SENT"]),
        gte(notificationCampaigns.startedAt, member.createdAt),
      ),
    )
    .orderBy(desc(notificationCampaigns.startedAt))
    .limit(LIMIT);
  for (const campaign of sent) {
    const notice = campaignPush(campaign.template as CampaignTemplate, campaign.launchAt, toRecipient(deps, member), campaign);
    items.push({
      id: `campaign-${campaign.id}`,
      kind: "announcement",
      title: notice.title,
      body: notice.body,
      at: (campaign.startedAt ?? campaign.launchAt).toISOString(),
    });
  }

  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, LIMIT);
}

/** Pushes to every live device of one member. Never throws: a push is a bonus on top of the in-app list. */
export async function pushToMember(deps: Deps, memberId: string, notice: PushNotice): Promise<void> {
  try {
    const devices = await deps.db
      .select()
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.memberId, memberId), isNull(pushSubscriptions.disabledAt)));
    if (devices.length === 0) return;
    const outcomes = await Promise.all(devices.map((device) => deps.push.send(device, notice)));
    const gone = devices.filter((_, index) => outcomes[index]?.outcome === "gone").map((device) => device.id);
    if (gone.length > 0) {
      await deps.db.update(pushSubscriptions).set({ disabledAt: new Date() }).where(inArray(pushSubscriptions.id, gone));
    }
  } catch (error) {
    console.error("[push] to member failed", error);
  }
}

/** Tells the inviter, on their phone, that a friend joined and moved them up. */
export async function notifyReferrerOfJoin(deps: Deps, friend: Member): Promise<void> {
  if (!friend.referredById) return;
  await pushToMember(deps, friend.referredById, {
    title: `You moved up ${PLACES_PER_INVITE} places`,
    body: "A friend just joined with your invite.",
    url: "/app?inbox=1",
    tag: "friend-joined",
  });
}

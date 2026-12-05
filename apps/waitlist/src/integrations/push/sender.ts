import { buildPushPayload, type VapidKeys } from "@block65/webcrypto-web-push";

export type { VapidKeys };

export interface StoredSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushNotice {
  title: string;
  body: string;
  /** Path on this site to open when the notification is tapped. */
  url: string;
  tag?: string;
}

export type PushOutcome = "sent" | "gone" | "failed";

export interface PushSender {
  readonly name: string;
  send(subscription: StoredSubscription, notice: PushNotice): Promise<{ outcome: PushOutcome; error?: string }>;
}

/** Web Push (RFC 8030/8291/8292) straight to the browser vendor's push service. */
export class WebPushSender implements PushSender {
  readonly name = "webpush";

  constructor(
    private readonly vapid: VapidKeys,
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async send(subscription: StoredSubscription, notice: PushNotice) {
    try {
      const payload = await buildPushPayload(
        { data: JSON.stringify(notice), options: { ttl: 24 * 60 * 60, urgency: "high", ...(notice.tag ? { topic: notice.tag } : {}) } },
        { endpoint: subscription.endpoint, expirationTime: null, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        this.vapid,
      );
      const response = await this.fetcher(subscription.endpoint, payload as RequestInit);
      if (response.status === 404 || response.status === 410) return { outcome: "gone" as const };
      if (!response.ok) {
        return { outcome: "failed" as const, error: `push ${response.status}: ${(await response.text().catch(() => "")).slice(0, 200)}` };
      }
      return { outcome: "sent" as const };
    } catch (error) {
      return { outcome: "failed" as const, error: String(error).slice(0, 300) };
    }
  }
}

export class MockPushSender implements PushSender {
  readonly name = "mock";
  readonly sent: { subscription: StoredSubscription; notice: PushNotice }[] = [];
  readonly gone = new Set<string>();

  async send(subscription: StoredSubscription, notice: PushNotice) {
    if (this.gone.has(subscription.endpoint)) return { outcome: "gone" as const };
    this.sent.push({ subscription, notice });
    return { outcome: "sent" as const };
  }
}

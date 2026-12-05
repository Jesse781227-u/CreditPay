import type { EmailMessage, EmailProvider, EmailResult } from "./provider";

/**
 * https://resend.com/docs/api-reference/emails/send-batch-emails
 * The batch endpoint takes up to 100 messages and validates them as a unit, so one
 * failed call fails every message in it; the caller retries the whole chunk.
 */
export class ResendEmailProvider implements EmailProvider {
  readonly name = "resend";
  readonly batchSize = 100;

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async send(messages: EmailMessage[]): Promise<EmailResult[]> {
    if (messages.length === 0) return [];
    const body = messages.map((message) => ({
      from: this.from,
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.unsubscribeUrl
        ? {
            headers: {
              "List-Unsubscribe": `<${message.unsubscribeUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          }
        : {}),
    }));
    let response: Response;
    try {
      response = await this.fetcher("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (error) {
      return messages.map(() => ({ ok: false as const, error: `network: ${String(error)}`.slice(0, 300) }));
    }
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      return messages.map(() => ({ ok: false as const, error: `resend ${response.status}: ${detail}` }));
    }
    const json = (await response.json().catch(() => null)) as { data?: { id?: string }[] } | null;
    return messages.map((_message, index) => ({ ok: true as const, id: json?.data?.[index]?.id ?? null }));
  }
}

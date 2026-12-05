import type { SmsProvider } from "./provider";

/**
 * Termii SMS. https://developers.termii.com/messaging-api
 * The base URL is per account (shown on the Termii dashboard). Numbers on the DND
 * register only receive messages sent on the "dnd" channel with an approved sender ID.
 */
export class TermiiSmsProvider implements SmsProvider {
  readonly name = "termii";

  constructor(
    private readonly options: { apiKey: string; senderId: string; baseUrl: string; channel?: string },
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async send(input: { to: string; message: string }): Promise<void> {
    const response = await this.fetcher(`${this.options.baseUrl.replace(/\/$/, "")}/api/sms/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: this.options.apiKey,
        to: input.to.replace(/^\+/, ""),
        from: this.options.senderId,
        sms: input.message,
        type: "plain",
        channel: this.options.channel ?? "dnd",
      }),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 200);
      throw new Error(`termii ${response.status}: ${detail}`);
    }
  }
}

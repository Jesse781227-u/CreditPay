import type { EmailMessage, EmailProvider, EmailResult } from "./provider";

/** Keeps mail in memory. Local tooling may print it; nothing is ever delivered. */
export class MockEmailProvider implements EmailProvider {
  readonly name = "mock";
  readonly batchSize = 100;
  readonly sent: EmailMessage[] = [];
  /** Addresses that should fail, for tests. */
  readonly failFor = new Set<string>();

  constructor(private readonly onSend?: (message: EmailMessage) => void) {}

  async send(messages: EmailMessage[]): Promise<EmailResult[]> {
    return messages.map((message) => {
      if (this.failFor.has(message.to)) return { ok: false, error: "mock failure" };
      this.sent.push(message);
      this.onSend?.(message);
      return { ok: true, id: null };
    });
  }
}

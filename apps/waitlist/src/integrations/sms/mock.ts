import type { SmsProvider } from "./provider";

/** Keeps messages in memory. Local tooling may print them; nothing is ever delivered. */
export class MockSmsProvider implements SmsProvider {
  readonly name = "mock";
  readonly sent: { to: string; message: string }[] = [];

  constructor(private readonly onSend?: (input: { to: string; message: string }) => void) {}

  async send(input: { to: string; message: string }): Promise<void> {
    this.sent.push(input);
    this.onSend?.(input);
  }
}

/** Email seam. Resend is the live adapter; nothing outside this folder knows its shape. */
export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** One-click unsubscribe URL (RFC 8058). Required by Gmail and Yahoo for bulk mail. */
  unsubscribeUrl?: string;
}

export type EmailResult = { ok: true; id: string | null } | { ok: false; error: string };

export interface EmailProvider {
  readonly name: string;
  /** Largest batch `send` accepts in one call. */
  readonly batchSize: number;
  /** Results are in the same order as `messages`. */
  send(messages: EmailMessage[]): Promise<EmailResult[]>;
}

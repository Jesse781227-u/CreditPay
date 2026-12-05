/** Text-message seam. Termii is the planned adapter; nothing outside this folder knows its shape. */
export interface SmsProvider {
  readonly name: string;
  send(input: { to: string; message: string }): Promise<void>;
}

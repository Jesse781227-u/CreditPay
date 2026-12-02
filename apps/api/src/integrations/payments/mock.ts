import { hmacSha256Hex, timingSafeEqual } from "../../lib/crypto";
import type {
  PaymentProvider,
  TransferRequest,
  TransferResult,
  TransferVerification,
} from "./provider";

/**
 * Deterministic provider used in tests and local development. Behaviour is scripted
 * through `queue`, which is what lets tests drive failure and pending paths.
 */
export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock";
  readonly calls: TransferRequest[] = [];
  private queue: TransferResult[] = [];
  private verifications = new Map<string, TransferVerification>();
  private counter = 0;

  constructor(private readonly webhookSecret = "test-webhook-secret") {}

  queueResult(result: TransferResult): void {
    this.queue.push(result);
  }

  setVerification(reference: string, verification: TransferVerification): void {
    this.verifications.set(reference, verification);
  }

  async initiateTransfer(request: TransferRequest): Promise<TransferResult> {
    this.calls.push(request);
    const scripted = this.queue.shift();
    if (scripted) return scripted;
    this.counter += 1;
    return { status: "PENDING", providerReference: `mock_trf_${this.counter}` };
  }

  async verifyTransfer(providerReference: string): Promise<TransferVerification> {
    return (
      this.verifications.get(providerReference) ?? {
        status: "PENDING",
        providerReference,
      }
    );
  }

  async verifyWebhook(rawBody: string, headers: Record<string, string>): Promise<boolean> {
    const provided = headers["x-mock-signature"] ?? "";
    const expected = await hmacSha256Hex(this.webhookSecret, rawBody);
    return timingSafeEqual(provided, expected);
  }
}

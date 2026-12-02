export type ProviderTransferStatus = "PENDING" | "SUCCESS" | "FAILED";

export interface TransferRequest {
  /** Our own unique reference; the provider must treat it as the idempotency key. */
  reference: string;
  amountKobo: number;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  narration: string;
  /** Vendor and transaction references travel for reconciliation, never for routing. */
  metadata: { transactionId: string; vendorId: string };
}

export interface TransferResult {
  status: ProviderTransferStatus;
  providerReference: string;
  failureReason?: string;
}

export interface TransferVerification {
  status: ProviderTransferStatus;
  amountKobo?: number;
  providerReference: string;
}

/**
 * The transfer provider seam. Note that no method accepts a "destination" that the
 * caller chose freely: the request object is built by the transfer service from the
 * approved vendor settlement record.
 */
export interface PaymentProvider {
  readonly name: string;
  initiateTransfer(request: TransferRequest): Promise<TransferResult>;
  verifyTransfer(providerReference: string): Promise<TransferVerification>;
  verifyWebhook(rawBody: string, headers: Record<string, string>): Promise<boolean>;
}

export interface TransferWebhookEvent {
  providerEventId: string;
  providerReference: string;
  status: ProviderTransferStatus;
  amountKobo?: number;
  failureReason?: string;
}

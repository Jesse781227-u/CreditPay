/**
 * Identity/provider abstraction. Monnify is the first adapter; tests and local
 * development use the mock. Nothing outside this folder knows the provider's shape.
 */

export interface BankAccountEnquiryInput {
  bankCode: string;
  accountNumber: string;
}

export interface BankAccountEnquiryResult {
  accountName: string;
  providerReference: string;
  bankName?: string;
}

export interface IdentityCheckResult {
  status: "VERIFIED" | "FAILED" | "MISMATCH";
  providerReference: string;
  /** Minimal, non-sensitive summary. Raw BVN/NIN is never returned to storage. */
  summary?: string;
}

export interface IdentityProvider {
  readonly name: string;
  verifyBvn(input: { bvn: string; userId: string }): Promise<IdentityCheckResult>;
  verifyNin(input: { nin: string; userId: string }): Promise<IdentityCheckResult>;
  verifyBankAccount(input: BankAccountEnquiryInput): Promise<BankAccountEnquiryResult>;
}

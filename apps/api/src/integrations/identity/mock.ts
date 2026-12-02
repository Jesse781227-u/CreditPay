import type {
  BankAccountEnquiryInput,
  BankAccountEnquiryResult,
  IdentityCheckResult,
  IdentityProvider,
} from "./provider";

const uuid = () => crypto.randomUUID();

/**
 * Test/local identity provider. Account names are looked up from a fixed table so a
 * name mismatch can be exercised without touching a real bureau.
 */
export class MockIdentityProvider implements IdentityProvider {
  readonly name = "mock";

  constructor(
    private readonly accountNames: Record<string, string> = {},
    private readonly defaultAccountName = "MOCK VERIFIED ENTERPRISE LIMITED",
  ) {}

  async verifyBvn(): Promise<IdentityCheckResult> {
    return { status: "VERIFIED", providerReference: `mock_bvn_${uuid()}` };
  }

  async verifyNin(): Promise<IdentityCheckResult> {
    return { status: "VERIFIED", providerReference: `mock_nin_${uuid()}` };
  }

  async verifyBankAccount(input: BankAccountEnquiryInput): Promise<BankAccountEnquiryResult> {
    return {
      accountName: this.accountNames[input.accountNumber] ?? this.defaultAccountName,
      providerReference: `mock_acct_${uuid()}`,
    };
  }
}

import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import type { Database, DbLike } from "@creditpay/database";
import {
  purchaseRequests,
  roles,
  userProfiles,
  userRoles,
  users,
  vendorAgreements,
  vendorBankAccountHistory,
  vendorBankAccounts,
  vendorLocations,
  vendorUsers,
  vendors,
} from "@creditpay/database";
import {
  DomainError,
  isSettlementAccountUsable,
  isVendorEligible,
  maskAccountNumber,
  newReference,
  type CreateVendorInput,
  type ProposeBankAccountInput,
  type Role,
  type UpdateVendorInput,
  type VendorStatus,
} from "@creditpay/shared";
import type { AppDependencies, AuthUser } from "../config";
import { decryptSecret, encryptSecret, hashPassword } from "../lib/crypto";
import { recordAudit } from "./audit";

export interface VendorBankView {
  id: string;
  bankName: string;
  bankCode: string;
  maskedAccountNumber: string;
  accountName: string;
  verificationStatus: string;
  approvalStatus: string;
  usable: boolean;
}

export interface VendorView {
  id: string;
  reference: string;
  businessName: string;
  registeredBusinessName: string | null;
  businessCategory: string;
  description: string;
  contactPerson: string;
  contactPhone: string;
  contactEmail: string;
  address: string;
  latitude: number;
  longitude: number;
  openingHours: string | null;
  status: VendorStatus;
  agreementReference: string;
  verifiedAt: Date | null;
  bankAccount: VendorBankView | null;
}

async function ensureRole(db: DbLike, name: Role): Promise<string> {
  const [existing] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, name)).limit(1);
  if (existing) return existing.id;
  const [created] = await db
    .insert(roles)
    .values({ name })
    .onConflictDoNothing()
    .returning({ id: roles.id });
  if (created) return created.id;
  const [raced] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, name)).limit(1);
  if (!raced) throw new DomainError("INTERNAL", `Role ${name} could not be created`);
  return raced.id;
}

export async function assignRole(db: DbLike, userId: string, role: Role): Promise<void> {
  const roleId = await ensureRole(db, role);
  await db.insert(userRoles).values({ userId, roleId }).onConflictDoNothing();
}

export async function rolesForUser(db: DbLike, userId: string): Promise<Role[]> {
  const rows = await db
    .select({ name: roles.name })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, userId));
  return rows.map((row) => row.name).filter((name): name is Role => {
    return (
      name === "super_admin" ||
      name === "operations_admin" ||
      name === "credit_officer" ||
      name === "finance_officer" ||
      name === "customer_support" ||
      name === "vendor_owner" ||
      name === "vendor_staff" ||
      name === "customer"
    );
  });
}

export async function vendorIdForUser(db: DbLike, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ vendorId: vendorUsers.vendorId })
    .from(vendorUsers)
    .where(eq(vendorUsers.userId, userId))
    .limit(1);
  return row?.vendorId ?? null;
}

function normaliseName(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Bank-returned names often append suffixes ("... LIMITED"); accept containment. */
export function namesMatch(expected: string, resolved: string): boolean {
  const a = normaliseName(expected);
  const b = normaliseName(resolved);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

export async function getCurrentBankAccount(db: DbLike, vendorId: string) {
  const [row] = await db
    .select()
    .from(vendorBankAccounts)
    .where(
      and(
        eq(vendorBankAccounts.vendorId, vendorId),
        eq(vendorBankAccounts.approvalStatus, "APPROVED"),
        isNull(vendorBankAccounts.supersededAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

function toBankView(account: typeof vendorBankAccounts.$inferSelect): VendorBankView {
  return {
    id: account.id,
    bankName: account.bankName,
    bankCode: account.bankCode,
    maskedAccountNumber: account.accountNumberMasked,
    accountName: account.accountName,
    verificationStatus: account.verificationStatus,
    approvalStatus: account.approvalStatus,
    usable: isSettlementAccountUsable(account),
  };
}

export async function toVendorView(
  db: DbLike,
  vendor: typeof vendors.$inferSelect,
): Promise<VendorView> {
  const bank = await getCurrentBankAccount(db, vendor.id);
  return {
    id: vendor.id,
    reference: vendor.reference,
    businessName: vendor.businessName,
    registeredBusinessName: vendor.registeredBusinessName,
    businessCategory: vendor.businessCategory,
    description: vendor.businessDescription,
    contactPerson: vendor.contactPerson,
    contactPhone: vendor.contactPhone,
    contactEmail: vendor.contactEmail,
    address: vendor.address,
    latitude: vendor.latitude,
    longitude: vendor.longitude,
    openingHours: vendor.openingHours,
    status: vendor.status,
    agreementReference: vendor.agreementReference,
    verifiedAt: vendor.verifiedAt,
    bankAccount: bank ? toBankView(bank) : null,
  };
}

export interface CreateVendorResult {
  vendor: VendorView;
  /** Returned exactly once so the super admin can hand it to the vendor owner. */
  temporaryOwnerPassword: string | null;
}

/**
 * Vendor creation is a super-admin-only operation. There is deliberately no public
 * counterpart anywhere in the routing table.
 */
export async function createVendor(
  db: Database,
  deps: AppDependencies,
  input: CreateVendorInput,
  actor: AuthUser,
): Promise<CreateVendorResult> {
  const accountNumberEncrypted = await encryptSecret(
    input.bank.accountNumber,
    deps.config.bankEncryptionKey,
  );

  return db.transaction(async (tx) => {
    const [vendor] = await tx
      .insert(vendors)
      .values({
        reference: newReference("VEN"),
        businessName: input.businessName,
        registeredBusinessName: input.registeredBusinessName ?? null,
        registrationNumber: input.registrationNumber ?? null,
        businessCategory: input.businessCategory,
        businessDescription: input.description,
        contactPerson: input.contactPerson,
        contactEmail: input.contactEmail,
        contactPhone: input.contactPhone,
        address: input.address,
        latitude: input.location.latitude,
        longitude: input.location.longitude,
        openingHours: input.openingHours ?? null,
        status: "VERIFICATION_PENDING",
        createdByAdminId: actor.id,
        assignedSalesRepresentativeId: input.assignedSalesRepresentativeId ?? null,
        agreementReference: input.agreementReference,
      })
      .returning();
    if (!vendor) throw new DomainError("INTERNAL", "Vendor could not be created");

    await tx.insert(vendorLocations).values({
      vendorId: vendor.id,
      label: "Main store",
      address: input.address,
      latitude: input.location.latitude,
      longitude: input.location.longitude,
      openingHours: input.openingHours ?? null,
      isPrimary: true,
      status: "ACTIVE",
    });

    const [bank] = await tx
      .insert(vendorBankAccounts)
      .values({
        vendorId: vendor.id,
        bankCode: input.bank.bankCode,
        bankName: input.bank.bankName,
        accountNumberEncrypted,
        accountNumberMasked: maskAccountNumber(input.bank.accountNumber),
        accountNumberLast4: input.bank.accountNumber.slice(-4),
        accountName: input.bank.accountName,
        createdBy: actor.id,
      })
      .returning();

    await tx.insert(vendorAgreements).values({
      vendorId: vendor.id,
      agreementReference: input.agreementReference,
      agreementStatus: "SIGNED",
      effectiveFrom: new Date(),
    });

    let temporaryOwnerPassword: string | null = null;
    if (input.owner) {
      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(or(eq(users.email, input.owner.email), eq(users.phone, input.owner.phone)))
        .limit(1);
      if (existing) {
        throw new DomainError("CONFLICT", "A user with this email or phone already exists");
      }

      temporaryOwnerPassword = `${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}Aa1`;
      const [owner] = await tx
        .insert(users)
        .values({
          reference: newReference("CUS"),
          email: input.owner.email,
          phone: input.owner.phone,
          passwordHash: await hashPassword(temporaryOwnerPassword),
          status: "PENDING_VERIFICATION",
        })
        .returning({ id: users.id });
      if (!owner) throw new DomainError("INTERNAL", "Vendor owner could not be created");

      await tx.insert(userProfiles).values({
        userId: owner.id,
        firstName: input.owner.firstName,
        lastName: input.owner.lastName,
      });
      await tx.insert(vendorUsers).values({
        vendorId: vendor.id,
        userId: owner.id,
        role: "OWNER",
      });
      await assignRole(tx, owner.id, "vendor_owner");
    }

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: "vendor.created",
      resourceType: "vendor",
      resourceId: vendor.id,
      metadata: {
        businessName: vendor.businessName,
        bankAccountMasked: bank?.accountNumberMasked,
      },
    });

    return { vendor: await toVendorView(tx, vendor), temporaryOwnerPassword };
  });
}

export async function listVendors(
  db: DbLike,
  filters: { status?: VendorStatus; category?: string; search?: string; limit: number; offset: number },
): Promise<{ items: VendorView[]; total: number }> {
  const conditions = [];
  if (filters.status) conditions.push(eq(vendors.status, filters.status));
  if (filters.category) {
    conditions.push(
      eq(
        vendors.businessCategory,
        filters.category as (typeof vendors.businessCategory.enumValues)[number],
      ),
    );
  }
  if (filters.search) {
    conditions.push(sql`${vendors.businessName} ilike ${`%${filters.search}%`}`);
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db
    .select()
    .from(vendors)
    .where(where)
    .orderBy(desc(vendors.createdAt))
    .limit(filters.limit)
    .offset(filters.offset);

  const [count] = await db
    .select({ total: sql<string>`count(*)::text` })
    .from(vendors)
    .where(where);

  return {
    items: await Promise.all(rows.map((row) => toVendorView(db, row))),
    total: Number(count?.total ?? 0),
  };
}

export async function getVendorById(db: DbLike, vendorId: string): Promise<VendorView> {
  const [vendor] = await db.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
  if (!vendor) throw new DomainError("NOT_FOUND", "Vendor not found");
  return toVendorView(db, vendor);
}

export async function updateVendor(
  db: Database,
  vendorId: string,
  input: UpdateVendorInput,
  actor: AuthUser,
): Promise<VendorView> {
  return db.transaction(async (tx) => {
    const [vendor] = await tx.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
    if (!vendor) throw new DomainError("NOT_FOUND", "Vendor not found");

    await tx
      .update(vendors)
      .set({
        ...(input.businessName ? { businessName: input.businessName } : {}),
        ...(input.registeredBusinessName !== undefined
          ? { registeredBusinessName: input.registeredBusinessName }
          : {}),
        ...(input.description ? { businessDescription: input.description } : {}),
        ...(input.contactPerson ? { contactPerson: input.contactPerson } : {}),
        ...(input.contactPhone ? { contactPhone: input.contactPhone } : {}),
        ...(input.contactEmail ? { contactEmail: input.contactEmail } : {}),
        ...(input.address ? { address: input.address } : {}),
        ...(input.openingHours !== undefined ? { openingHours: input.openingHours } : {}),
        ...(input.location ? { latitude: input.location.latitude, longitude: input.location.longitude } : {}),
        updatedAt: new Date(),
      })
      .where(eq(vendors.id, vendorId));

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: "vendor.updated",
      resourceType: "vendor",
      resourceId: vendorId,
      metadata: { fields: Object.keys(input) },
    });

    const [updated] = await tx.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
    if (!updated) throw new DomainError("INTERNAL", "Vendor update failed");
    return toVendorView(tx, updated);
  });
}

export async function verifyBusiness(
  db: Database,
  vendorId: string,
  actor: AuthUser,
  notes?: string,
): Promise<VendorView> {
  return db.transaction(async (tx) => {
    const [vendor] = await tx.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
    if (!vendor) throw new DomainError("NOT_FOUND", "Vendor not found");
    if (vendor.status === "TERMINATED") {
      throw new DomainError("CONFLICT", "Terminated vendors cannot be verified");
    }

    await tx
      .update(vendors)
      .set({ verifiedAt: new Date(), updatedAt: new Date() })
      .where(eq(vendors.id, vendorId));

    await tx
      .update(vendorLocations)
      .set({ verifiedAt: new Date(), verifiedBy: actor.id })
      .where(eq(vendorLocations.vendorId, vendorId));

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: "vendor.business_verified",
      resourceType: "vendor",
      resourceId: vendorId,
      metadata: { notes: notes ?? null },
    });

    const [updated] = await tx.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
    if (!updated) throw new DomainError("INTERNAL", "Vendor update failed");
    return toVendorView(tx, updated);
  });
}

export async function verifyBankAccount(
  db: Database,
  deps: AppDependencies,
  vendorId: string,
  actor: AuthUser,
  accountId?: string,
): Promise<VendorBankView> {
  const [vendor] = await db.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
  if (!vendor) throw new DomainError("NOT_FOUND", "Vendor not found");

  const [account] = accountId
    ? await db
        .select()
        .from(vendorBankAccounts)
        .where(and(eq(vendorBankAccounts.id, accountId), eq(vendorBankAccounts.vendorId, vendorId)))
        .limit(1)
    : await db
        .select()
        .from(vendorBankAccounts)
        .where(and(eq(vendorBankAccounts.vendorId, vendorId), isNull(vendorBankAccounts.supersededAt)))
        .orderBy(desc(vendorBankAccounts.createdAt))
        .limit(1);
  if (!account) throw new DomainError("NOT_FOUND", "Bank account not found");
  if (account.approvalStatus === "APPROVED") {
    throw new DomainError("CONFLICT", "Account is already approved");
  }

  const accountNumber = await decryptSecret(
    account.accountNumberEncrypted,
    deps.config.bankEncryptionKey,
  );
  const enquiry = await deps.identity.verifyBankAccount({
    bankCode: account.bankCode,
    accountNumber,
  });
  const matched = namesMatch(account.accountName, enquiry.accountName);

  await db.transaction(async (tx) => {
    await tx
      .update(vendorBankAccounts)
      .set({
        verificationStatus: matched ? "VERIFIED" : "MISMATCH",
        verificationProvider: deps.identity.name,
        verificationReference: enquiry.providerReference,
        resolvedAccountName: enquiry.accountName,
        verifiedBy: actor.id,
        verifiedAt: new Date(),
        approvalStatus: "PENDING",
      })
      .where(eq(vendorBankAccounts.id, account.id));

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: "vendor.bank_account_verified",
      resourceType: "vendor_bank_account",
      resourceId: account.id,
      metadata: {
        vendorId,
        resolvedAccountName: enquiry.accountName,
        matched,
        providerReference: enquiry.providerReference,
      },
    });
  });

  const [updated] = await db
    .select()
    .from(vendorBankAccounts)
    .where(eq(vendorBankAccounts.id, account.id))
    .limit(1);
  if (!updated) throw new DomainError("INTERNAL", "Bank account update failed");
  return toBankView(updated);
}

export async function approveBankAccount(
  db: Database,
  vendorId: string,
  accountId: string,
  actor: AuthUser,
  decision: "APPROVED" | "REJECTED",
  reason: string,
): Promise<VendorBankView> {
  return db.transaction(async (tx) => {
    const [account] = await tx
      .select()
      .from(vendorBankAccounts)
      .where(and(eq(vendorBankAccounts.id, accountId), eq(vendorBankAccounts.vendorId, vendorId)))
      .limit(1);
    if (!account) throw new DomainError("NOT_FOUND", "Bank account not found");
    if (account.approvalStatus === "APPROVED") {
      throw new DomainError("CONFLICT", "Account is already approved");
    }
    if (account.supersededAt) throw new DomainError("CONFLICT", "Account is superseded");

    if (decision === "APPROVED") {
      if (account.verificationStatus !== "VERIFIED") {
        throw new DomainError(
          "VENDOR_BANK_ACCOUNT_NOT_VERIFIED",
          "Account must be verified before approval",
        );
      }
      // Four eyes: the approver must be independent of the verifier and the creator.
      if (account.verifiedBy === actor.id || account.createdBy === actor.id) {
        throw new DomainError(
          "FORBIDDEN",
          "A different administrator must approve this settlement account",
        );
      }

      const [previous] = await tx
        .select()
        .from(vendorBankAccounts)
        .where(
          and(
            eq(vendorBankAccounts.vendorId, vendorId),
            eq(vendorBankAccounts.approvalStatus, "APPROVED"),
            isNull(vendorBankAccounts.supersededAt),
          ),
        )
        .limit(1);

      const now = new Date();
      if (previous) {
        await tx
          .update(vendorBankAccounts)
          .set({
            approvalStatus: "SUPERSEDED",
            supersededAt: now,
            effectiveUntil: now,
          })
          .where(eq(vendorBankAccounts.id, previous.id));
      }

      await tx
        .update(vendorBankAccounts)
        .set({
          approvalStatus: "APPROVED",
          approvedBy: actor.id,
          approvedAt: now,
          effectiveFrom: now,
          rejectionReason: null,
        })
        .where(eq(vendorBankAccounts.id, account.id));

      await tx.insert(vendorBankAccountHistory).values({
        vendorId,
        previousAccountId: previous?.id ?? null,
        newAccountId: account.id,
        changeReason: reason,
        requestedBy: account.createdBy ?? actor.id,
        approvedBy: actor.id,
      });
    } else {
      await tx
        .update(vendorBankAccounts)
        .set({ approvalStatus: "REJECTED", rejectionReason: reason })
        .where(eq(vendorBankAccounts.id, account.id));
    }

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: decision === "APPROVED" ? "vendor.bank_account_approved" : "vendor.bank_account_rejected",
      resourceType: "vendor_bank_account",
      resourceId: account.id,
      metadata: { vendorId, reason },
    });

    const [updated] = await tx
      .select()
      .from(vendorBankAccounts)
      .where(eq(vendorBankAccounts.id, account.id))
      .limit(1);
    if (!updated) throw new DomainError("INTERNAL", "Bank account update failed");
    return toBankView(updated);
  });
}

/**
 * A settlement change is a request, never a write to the live account. The proposed
 * row sits unverified until an independent administrator verifies and approves it.
 */
export async function proposeBankAccountChange(
  db: Database,
  deps: AppDependencies,
  vendorId: string,
  input: ProposeBankAccountInput,
  actor: AuthUser,
): Promise<VendorBankView> {
  const encrypted = await encryptSecret(input.accountNumber, deps.config.bankEncryptionKey);
  return db.transaction(async (tx) => {
    const [vendor] = await tx.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
    if (!vendor) throw new DomainError("NOT_FOUND", "Vendor not found");

    const [created] = await tx
      .insert(vendorBankAccounts)
      .values({
        vendorId,
        bankCode: input.bankCode,
        bankName: input.bankName,
        accountNumberEncrypted: encrypted,
        accountNumberMasked: maskAccountNumber(input.accountNumber),
        accountNumberLast4: input.accountNumber.slice(-4),
        accountName: input.accountName,
        approvalStatus: "PENDING",
        createdBy: actor.id,
      })
      .returning();
    if (!created) throw new DomainError("INTERNAL", "Bank account proposal failed");

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: "vendor.bank_account_change_requested",
      resourceType: "vendor_bank_account",
      resourceId: created.id,
      metadata: { vendorId, reason: input.reason, masked: created.accountNumberMasked },
    });

    return toBankView(created);
  });
}

export async function setVendorStatus(
  db: Database,
  vendorId: string,
  status: VendorStatus,
  actor: AuthUser,
  reason?: string,
): Promise<VendorView> {
  return db.transaction(async (tx) => {
    const [vendor] = await tx.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
    if (!vendor) throw new DomainError("NOT_FOUND", "Vendor not found");

    if (status === "ACTIVE" || status === "APPROVED") {
      if (!vendor.verifiedAt) {
        throw new DomainError("VENDOR_NOT_ELIGIBLE", "Business verification is incomplete");
      }
      const bank = await getCurrentBankAccount(tx, vendorId);
      if (!bank || !isSettlementAccountUsable(bank)) {
        throw new DomainError(
          "VENDOR_BANK_ACCOUNT_NOT_VERIFIED",
          "An approved settlement account is required",
        );
      }
    }

    const now = new Date();
    await tx
      .update(vendors)
      .set({
        status,
        updatedAt: now,
        ...(status === "SUSPENDED" ? { suspendedAt: now, suspensionReason: reason ?? null } : {}),
        ...(status === "ACTIVE" ? { activatedAt: now } : {}),
        ...(status === "TERMINATED" ? { terminatedAt: now } : {}),
      })
      .where(eq(vendors.id, vendorId));

    // Suspending a vendor must immediately invalidate outstanding store requests.
    if (status === "SUSPENDED" || status === "TERMINATED") {
      await tx
        .update(purchaseRequests)
        .set({ status: "CANCELLED", cancelledAt: now, updatedAt: now })
        .where(
          and(eq(purchaseRequests.vendorId, vendorId), eq(purchaseRequests.status, "AWAITING_CUSTOMER")),
        );
    }

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.roles.join(","),
      action: `vendor.${status.toLowerCase()}`,
      resourceType: "vendor",
      resourceId: vendorId,
      metadata: { reason: reason ?? null, previousStatus: vendor.status },
    });

    const [updated] = await tx.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
    if (!updated) throw new DomainError("INTERNAL", "Vendor update failed");
    return toVendorView(tx, updated);
  });
}

export interface NearbyVendor extends VendorView {
  distanceKm: number;
}

export async function nearbyVendors(
  db: DbLike,
  input: { latitude: number; longitude: number; radiusKm: number; limit: number },
): Promise<NearbyVendor[]> {
  const distance = sql<number>`(
    6371 * acos(
      least(1, greatest(-1,
        cos(radians(${input.latitude})) * cos(radians(${vendors.latitude})) *
        cos(radians(${vendors.longitude}) - radians(${input.longitude})) +
        sin(radians(${input.latitude})) * sin(radians(${vendors.latitude}))
      ))
    )
  )`;

  const rows = await db
    .select({ vendor: vendors, distanceKm: distance })
    .from(vendors)
    .where(
      and(
        isVendorEligibleSql(),
        sql`${distance} <= ${input.radiusKm}`,
      ),
    )
    .orderBy(distance)
    .limit(input.limit);

  return Promise.all(
    rows.map(async (row) => ({
      ...(await toVendorView(db, row.vendor)),
      distanceKm: Number(row.distanceKm),
    })),
  );
}

function isVendorEligibleSql() {
  return sql`${vendors.status} in ('APPROVED', 'ACTIVE')`;
}

/** Directory listing only ever exposes eligible vendors. */
export async function publicVendorDirectory(
  db: DbLike,
  filters: { category?: string; search?: string; limit: number; offset: number },
): Promise<{ items: VendorView[]; total: number }> {
  const conditions = [isVendorEligibleSql()];
  if (filters.category) {
    conditions.push(
      eq(
        vendors.businessCategory,
        filters.category as (typeof vendors.businessCategory.enumValues)[number],
      ),
    );
  }
  if (filters.search) {
    conditions.push(sql`${vendors.businessName} ilike ${`%${filters.search}%`}`);
  }
  const where = and(...conditions);

  const rows = await db
    .select()
    .from(vendors)
    .where(where)
    .orderBy(desc(vendors.businessName))
    .limit(filters.limit)
    .offset(filters.offset);

  const [count] = await db.select({ total: sql<string>`count(*)::text` }).from(vendors).where(where);

  return {
    items: await Promise.all(rows.map((row) => toVendorView(db, row))),
    total: Number(count?.total ?? 0),
  };
}

export async function assertVendorCanTransact(
  db: DbLike,
  vendorId: string,
): Promise<{ vendor: typeof vendors.$inferSelect; bank: typeof vendorBankAccounts.$inferSelect }> {
  const [vendor] = await db.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
  if (!vendor) throw new DomainError("NOT_FOUND", "Vendor not found");
  if (!isVendorEligible(vendor.status)) {
    throw new DomainError("VENDOR_NOT_ELIGIBLE", "Vendor is not eligible for transactions", {
      status: vendor.status,
    });
  }
  const bank = await getCurrentBankAccount(db, vendorId);
  if (!bank) {
    throw new DomainError(
      "VENDOR_BANK_ACCOUNT_NOT_VERIFIED",
      "Vendor has no approved settlement account",
    );
  }
  if (!isSettlementAccountUsable(bank)) {
    throw new DomainError(
      "VENDOR_BANK_ACCOUNT_NOT_VERIFIED",
      "Vendor settlement account is not usable",
    );
  }
  return { vendor, bank };
}

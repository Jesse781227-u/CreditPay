/**
 * Role based access control. The UI may hide controls, but this map is the only
 * authority: every protected operation is checked on the server.
 */

export const ROLES = [
  "super_admin",
  "operations_admin",
  "credit_officer",
  "finance_officer",
  "customer_support",
  "vendor_owner",
  "vendor_staff",
  "customer",
] as const;

export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  // vendor lifecycle
  "vendor.create",
  "vendor.read",
  "vendor.update",
  "vendor.approve",
  "vendor.activate",
  "vendor.suspend",
  "vendor.terminate",
  "vendor.assign_sales_rep",
  // vendor verification — deliberately split from vendor.update so that the person who
  // edits a vendor cannot also approve its settlement account
  "vendor.verify_business",
  "vendor.verify_bank",
  "vendor.approve_bank",
  "vendor.request_bank_change",
  // credit
  "credit.application.review",
  "credit.limit.adjust",
  "credit.suspend",
  "credit.read",
  // money
  "transfer.read",
  "transfer.retry",
  "ledger.read",
  "reconciliation.run",
  "refund.approve",
  // customers
  "customer.read",
  "customer.suspend",
  // platform
  "staff.manage",
  "audit.read",
  "settings.manage",
  // pre-launch waitlist
  "waitlist.read",
  "waitlist.notify",
  /** Release a member's registered phone so they can move to a new one. */
  "waitlist.devices",
  // vendor self-service
  "vendor.self.read",
  "vendor.self.update_profile",
  "vendor.self.purchase.create",
  "vendor.self.transaction.read",
  // customer self-service
  "customer.self.read",
  "customer.self.purchase.authorise",
  "customer.self.repayment.create",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL: readonly Permission[] = PERMISSIONS;

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  super_admin: ALL,
  operations_admin: [
    "vendor.read",
    "vendor.update",
    "vendor.approve",
    "vendor.activate",
    "vendor.suspend",
    "vendor.assign_sales_rep",
    "vendor.verify_business",
    "credit.read",
    "customer.read",
    "transfer.read",
    "audit.read",
    "waitlist.read",
    "waitlist.notify",
    "waitlist.devices",
  ],
  credit_officer: [
    "credit.application.review",
    "credit.limit.adjust",
    "credit.suspend",
    "credit.read",
    "customer.read",
  ],
  finance_officer: [
    "transfer.read",
    "transfer.retry",
    "ledger.read",
    "reconciliation.run",
    "refund.approve",
    "vendor.read",
    "credit.read",
    "customer.read",
  ],
  customer_support: ["customer.read", "credit.read", "vendor.read", "transfer.read", "waitlist.read", "waitlist.devices"],
  vendor_owner: [
    "vendor.self.read",
    "vendor.self.update_profile",
    "vendor.self.purchase.create",
    "vendor.self.transaction.read",
  ],
  vendor_staff: ["vendor.self.read", "vendor.self.purchase.create", "vendor.self.transaction.read"],
  customer: [
    "customer.self.read",
    "customer.self.purchase.authorise",
    "customer.self.repayment.create",
  ],
};

export function permissionsFor(roles: readonly Role[]): Set<Permission> {
  const result = new Set<Permission>();
  for (const role of roles) for (const permission of ROLE_PERMISSIONS[role]) result.add(permission);
  return result;
}

export function hasPermission(roles: readonly Role[], permission: Permission): boolean {
  return permissionsFor(roles).has(permission);
}

/**
 * Four-eyes rules: the same administrator may not both make and approve a sensitive
 * change. Returns the conflicting role check for callers to enforce against actor ids.
 */
export const FOUR_EYES_REQUIRED: readonly Permission[] = [
  "vendor.approve_bank",
  "credit.limit.adjust",
  "refund.approve",
];

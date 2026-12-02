import type { DbLike } from "@creditpay/database";
import { auditLogs } from "@creditpay/database";

export interface AuditInput {
  actorId: string | null;
  actorRole?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Audit rows are written in the same transaction as the change they describe, so a
 * committed financial mutation can never exist without its audit trail.
 */
export async function recordAudit(db: DbLike, input: AuditInput): Promise<void> {
  await db.insert(auditLogs).values({
    actorId: input.actorId,
    actorRole: input.actorRole ?? null,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    metadata: input.metadata ?? null,
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
  });
}

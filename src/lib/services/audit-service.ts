import type { Prisma, Role } from "@prisma/client";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";

export interface AuditInput {
  actorId?: string | null;
  actorRole?: Role | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Prisma.InputJsonValue;
  ip?: string | null;
}

export async function writeAuditLog(input: AuditInput): Promise<void> {
  try {
    await db().auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorRole: input.actorRole ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: input.metadata,
        ip: input.ip ?? null,
      },
    });
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error), action: input.action },
      "audit log write failed",
    );
  }
}

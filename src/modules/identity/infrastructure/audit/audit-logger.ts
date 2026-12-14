import type { AuditOutcome, AuthAuditEventType, Prisma } from '@/generated/prisma/client';
import { prisma } from '@/shared/database/prisma';
import { logger } from '@/shared/logger';

export interface AuditEventInput {
  actorUserId?: string | null;
  targetUserId?: string | null;
  eventType: AuthAuditEventType;
  outcome: AuditOutcome;
  correlationId?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuthAuditEvent(input: AuditEventInput): Promise<void> {
  const correlationId = input.correlationId ?? crypto.randomUUID();
  try {
    await prisma.authAuditLog.create({
      data: {
        actorUserId: input.actorUserId ?? null,
        targetUserId: input.targetUserId ?? null,
        eventType: input.eventType,
        outcome: input.outcome,
        correlationId,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent?.slice(0, 255) ?? null,
        metadataJson: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  } catch (err) {
    // Audit logging should never crash the caller, but must be logged safely.
    logger.error('Failed to persist AuthAuditLog', {
      eventType: input.eventType,
      correlationId,
      error: err,
    });
  }
}

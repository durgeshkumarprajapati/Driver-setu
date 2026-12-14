import { NextResponse } from 'next/server';
import { getAdminOperationsReconciliation } from '@/modules/administration';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { prisma } from '@/shared/database/prisma';
import { AppError, toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const admin = await requirePermission('admin:operations:reconciliation:read');
    const limit = await getRateLimiter().consume(`admin-recon:${admin.userId}`, 60, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const reconciliation = await getAdminOperationsReconciliation();
    await prisma.adminAuditLog.create({
      data: {
        adminUserId: admin.userId,
        action: 'RECONCILIATION_ACCESSED',
        targetType: 'RECONCILIATION',
        targetId: 'operations-summary',
        metadataJson: {
          permission: 'admin:operations:reconciliation:read',
          capturedPaymentCount: reconciliation.capturedPaymentCount,
        },
      },
    });
    return NextResponse.json({ reconciliation }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

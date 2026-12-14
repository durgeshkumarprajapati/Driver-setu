import { NextRequest, NextResponse } from 'next/server';
import {
  requirePermission,
  updateUserAccountStatus,
  updateUserStatusSchema,
} from '@/modules/identity';
import { extractRequestMeta } from '@/modules/identity/infrastructure/http';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const actor = await requirePermission('admin:manage_users');
    const limit = await getRateLimiter().consume(`admin-status:${actor.userId}`, 30, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many status update requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const { userId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = validateInput(updateUserStatusSchema, body);

    await updateUserAccountStatus(userId, parsed.status, actor.userId, extractRequestMeta(request));

    return NextResponse.json({ updated: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

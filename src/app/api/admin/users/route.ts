import { NextRequest, NextResponse } from 'next/server';
import { listAdminManagedUsers } from '@/modules/administration';
import { requirePermission } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    const actor = await requirePermission('admin:manage_roles');
    const limitCheck = await getRateLimiter().consume(
      `admin-users-list:${actor.userId}`,
      60,
      60_000
    );
    if (!limitCheck.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many requests.', 429, {
        retryAfterSeconds: limitCheck.retryAfterSeconds,
      });
    }

    const rawLimit = Number(new URL(request.url).searchParams.get('limit') ?? '50');
    const users = await listAdminManagedUsers(Number.isFinite(rawLimit) ? rawLimit : 50);
    return NextResponse.json({ users }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

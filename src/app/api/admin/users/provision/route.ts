import { NextRequest, NextResponse } from 'next/server';
import { adminProvisionSchema, provisionAdminAccount, requirePermission } from '@/modules/identity';
import { extractRequestMeta } from '@/modules/identity/infrastructure/http';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { AppError, toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const actor = await requirePermission('admin:manage_roles');
    const limit = await getRateLimiter().consume(`admin-prov:${actor.userId}`, 15, 60_000);
    if (!limit.allowed) {
      throw new AppError('VALIDATION_ERROR', 'Too many admin provisioning requests.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const body = await request.json().catch(() => null);
    const parsed = validateInput(adminProvisionSchema, body);
    const created = await provisionAdminAccount(parsed, actor.userId, extractRequestMeta(request));
    return NextResponse.json({ admin: created }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

import { NextRequest, NextResponse } from 'next/server';
import type { ReviewModerationStatus } from '@/generated/prisma/client';
import { listAdminReviews } from '@/modules/disputes';
import { requirePermission } from '@/modules/identity';
import { toErrorResponse } from '@/shared/errors';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  try {
    await requirePermission('review:moderate_all');
    const statusParam = new URL(request.url).searchParams.get(
      'status'
    ) as ReviewModerationStatus | null;
    const reviews = await listAdminReviews(statusParam ?? undefined);
    return NextResponse.json({ reviews }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}

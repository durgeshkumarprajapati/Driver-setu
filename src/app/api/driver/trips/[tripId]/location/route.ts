import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { postDriverLocation, postLocationSchema } from '@/modules/tracking';
import { toErrorResponse } from '@/shared/errors';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest, context: { params: Promise<{ tripId: string }> }) {
  try {
    assertSameOriginRequest(request);
    const session = await requirePermission('tracking:share_own');
    const { tripId } = await context.params;
    const body = await request.json().catch(() => null);
    const input = validateInput(postLocationSchema, body);
    const result = await postDriverLocation(tripId, session.userId, input);
    return NextResponse.json({ ok: true, ...result }, { status: 200, headers: NO_STORE });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE });
  }
}

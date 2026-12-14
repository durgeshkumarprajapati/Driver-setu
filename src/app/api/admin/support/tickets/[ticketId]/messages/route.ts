import { NextRequest } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { adminMessageSchema, postAdminSupportMessage } from '@/modules/support';
import { jsonError, jsonOk } from '@/modules/support/infrastructure/route-helpers';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ ticketId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const ctx = await requirePermission('support:manage');
    const { ticketId } = await params;
    const body = await request.json().catch(() => null);
    const input = validateInput(adminMessageSchema, body);
    return jsonOk(await postAdminSupportMessage(ctx.authSession, ticketId, input), 201);
  } catch (err) {
    return jsonError(err);
  }
}

import { NextRequest } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { closeMySupportTicket } from '@/modules/support';
import { jsonError, jsonOk } from '@/modules/support/infrastructure/route-helpers';
import { assertSameOriginRequest } from '@/shared/security/csrf';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ ticketId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const ctx = await requirePermission('support:create_own');
    const { ticketId } = await params;
    return jsonOk(await closeMySupportTicket(ctx.authSession, ticketId));
  } catch (err) {
    return jsonError(err);
  }
}

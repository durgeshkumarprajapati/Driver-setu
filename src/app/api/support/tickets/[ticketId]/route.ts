import { NextRequest } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { getMySupportTicket } from '@/modules/support';
import { jsonError, jsonOk } from '@/modules/support/infrastructure/route-helpers';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ ticketId: string }> }
) {
  try {
    const ctx = await requirePermission('support:read_own');
    const { ticketId } = await params;
    return jsonOk({ ticket: await getMySupportTicket(ctx.authSession, ticketId) });
  } catch (err) {
    return jsonError(err);
  }
}

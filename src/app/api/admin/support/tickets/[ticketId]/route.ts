import { NextRequest } from 'next/server';
import { requirePermission } from '@/modules/identity';
import {
  adminUpdateTicketSchema,
  getAdminSupportTicket,
  updateAdminSupportTicket,
} from '@/modules/support';
import { jsonError, jsonOk } from '@/modules/support/infrastructure/route-helpers';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ ticketId: string }> }
) {
  try {
    const ctx = await requirePermission('support:manage');
    const { ticketId } = await params;
    return jsonOk({ ticket: await getAdminSupportTicket(ctx.authSession, ticketId) });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ ticketId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const ctx = await requirePermission('support:manage');
    const { ticketId } = await params;
    const body = await request.json().catch(() => null);
    const input = validateInput(adminUpdateTicketSchema, body);
    await updateAdminSupportTicket(ctx.authSession, ticketId, input);
    return jsonOk({ ticket: await getAdminSupportTicket(ctx.authSession, ticketId) });
  } catch (err) {
    return jsonError(err);
  }
}

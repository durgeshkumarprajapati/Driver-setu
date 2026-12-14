import { NextRequest } from 'next/server';
import { requirePermission } from '@/modules/identity';
import {
  createSupportTicket,
  createTicketSchema,
  listMySupportTickets,
  listTicketsQuerySchema,
} from '@/modules/support';
import { jsonError, jsonOk } from '@/modules/support/infrastructure/route-helpers';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const ctx = await requirePermission('support:read_own');
    const query = validateInput(
      listTicketsQuerySchema,
      Object.fromEntries(new URL(request.url).searchParams)
    );
    return jsonOk(await listMySupportTickets(ctx.authSession, query));
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const ctx = await requirePermission('support:create_own');
    const body = await request.json().catch(() => null);
    const input = validateInput(createTicketSchema, body);
    return jsonOk({ ticket: await createSupportTicket(ctx.authSession, input) }, 201);
  } catch (err) {
    return jsonError(err);
  }
}

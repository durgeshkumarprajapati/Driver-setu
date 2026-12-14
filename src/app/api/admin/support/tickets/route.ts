import { NextRequest } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { adminListQuerySchema, listAdminSupportTickets } from '@/modules/support';
import { jsonError, jsonOk } from '@/modules/support/infrastructure/route-helpers';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const ctx = await requirePermission('support:manage');
    const query = validateInput(
      adminListQuerySchema,
      Object.fromEntries(new URL(request.url).searchParams)
    );
    return jsonOk(await listAdminSupportTickets(ctx.authSession, query));
  } catch (err) {
    return jsonError(err);
  }
}

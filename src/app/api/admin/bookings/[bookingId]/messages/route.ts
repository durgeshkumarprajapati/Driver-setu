import { NextRequest } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { adminViewChat, listMessagesQuerySchema } from '@/modules/chat';
import { jsonError, jsonOk } from '@/modules/support/infrastructure/route-helpers';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

/** Read-only admin view of a booking's chat for dispute handling. Every call writes an audit row. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  try {
    const ctx = await requirePermission('dispute:manage_all');
    const { bookingId } = await params;
    const sp = request.nextUrl.searchParams;
    const query = validateInput(listMessagesQuerySchema, {
      ...(sp.get('after') ? { after: sp.get('after') } : {}),
      ...(sp.get('limit') ? { limit: sp.get('limit') } : {}),
    });
    return jsonOk(await adminViewChat(ctx.userId, bookingId, query));
  } catch (err) {
    return jsonError(err);
  }
}

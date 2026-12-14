import { requirePermission } from '@/modules/identity';
import { getUnreadChatCount } from '@/modules/chat';
import { jsonError, jsonOk } from '@/modules/support/infrastructure/route-helpers';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const ctx = await requirePermission('chat:use');
    return jsonOk({ unreadCount: await getUnreadChatCount(ctx.authSession) });
  } catch (err) {
    return jsonError(err);
  }
}

import { NextRequest } from 'next/server';
import { requirePermission } from '@/modules/identity';
import {
  getChatThread,
  listMessagesQuerySchema,
  sendChatMessage,
  sendMessageSchema,
} from '@/modules/chat';
import { jsonError, jsonOk } from '@/modules/support/infrastructure/route-helpers';
import { assertSameOriginRequest } from '@/shared/security/csrf';
import { validateInput } from '@/shared/validation';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  try {
    const ctx = await requirePermission('chat:use');
    const { bookingId } = await params;
    const sp = request.nextUrl.searchParams;
    const query = validateInput(listMessagesQuerySchema, {
      ...(sp.get('after') ? { after: sp.get('after') } : {}),
      ...(sp.get('limit') ? { limit: sp.get('limit') } : {}),
    });
    return jsonOk(await getChatThread(ctx.authSession, bookingId, query));
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  try {
    assertSameOriginRequest(request);
    const ctx = await requirePermission('chat:use');
    const { bookingId } = await params;
    const body = await request.json().catch(() => null);
    const input = validateInput(sendMessageSchema, body);
    return jsonOk({ message: await sendChatMessage(ctx.authSession, bookingId, input) }, 201);
  } catch (err) {
    return jsonError(err);
  }
}

import { dispatchNotification } from '@/modules/notifications';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import {
  CHAT_DEFAULT_PAGE_SIZE,
  CHAT_MAX_MESSAGES_PER_BOOKING,
  CHAT_RATE_LIMIT,
  chatNotificationKey,
  type ChatState,
} from '@/modules/chat/domain/chat-rules';
import {
  countMessagesRepo,
  countUnreadForUserRepo,
  createMessageRepo,
  listMessagesRepo,
  loadChatContextRepo,
  markOtherPartyReadRepo,
  writeChatViewedAuditRepo,
  type ChatContext,
  type ChatMessageDto,
} from '@/modules/chat/infrastructure/chat-repository';
import type { ListMessagesQuery, SendMessageInput } from '@/modules/chat/validation/chat-schema';
import { assertPermission, type AuthSession } from '@/shared/auth';
import { AppError, ConflictError, NotFoundError } from '@/shared/errors';

export interface ChatThreadDto {
  messages: ChatMessageDto[];
  chatState: ChatState;
  otherPartyName: string;
  unreadCount: number;
}

function otherPartyName(ctx: ChatContext): string {
  return ctx.viewerRole === 'CUSTOMER' ? ctx.driverName : ctx.customerName;
}

async function participantContext(actor: AuthSession, bookingId: string, now: Date) {
  assertPermission(actor, 'chat:use');
  const ctx = await loadChatContextRepo(bookingId, actor.userId, now);
  if (ctx.availability === 'EXPIRED') throw new NotFoundError('Chat not found');
  return { ctx, state: ctx.availability as ChatState };
}

/** Lists messages (oldest first) and marks the other party's messages as read. */
export async function getChatThread(
  actor: AuthSession,
  bookingId: string,
  query: ListMessagesQuery,
  now: Date = new Date()
): Promise<ChatThreadDto> {
  const { ctx, state } = await participantContext(actor, bookingId, now);
  if (state === 'CLOSED') {
    return {
      messages: [],
      chatState: 'CLOSED',
      otherPartyName: otherPartyName(ctx),
      unreadCount: 0,
    };
  }
  const unreadCount = await markOtherPartyReadRepo(bookingId, actor.userId, now);
  const messages = await listMessagesRepo(bookingId, actor.userId, {
    after: query.after,
    limit: query.limit ?? CHAT_DEFAULT_PAGE_SIZE,
  });
  return { messages, chatState: state, otherPartyName: otherPartyName(ctx), unreadCount };
}

export async function sendChatMessage(
  actor: AuthSession,
  bookingId: string,
  input: SendMessageInput,
  now: Date = new Date()
): Promise<ChatMessageDto> {
  const { ctx, state } = await participantContext(actor, bookingId, now);
  if (state !== 'OPEN') throw new ConflictError('This chat is not open for new messages');
  const body = input.body.trim();
  if (body.length === 0) throw new AppError('VALIDATION_ERROR', 'Message cannot be empty.', 400);

  const limit = await getRateLimiter().consume(
    `chat:${actor.userId}:${bookingId}`,
    CHAT_RATE_LIMIT.limit,
    CHAT_RATE_LIMIT.windowMs
  );
  if (!limit.allowed) {
    throw new AppError('VALIDATION_ERROR', 'You are sending messages too fast.', 429, {
      retryAfterSeconds: limit.retryAfterSeconds,
    });
  }
  if ((await countMessagesRepo(bookingId)) >= CHAT_MAX_MESSAGES_PER_BOOKING) {
    throw new ConflictError('This chat has reached its message limit');
  }

  const message = await createMessageRepo(
    bookingId,
    { userId: actor.userId, role: ctx.viewerRole },
    body
  );

  const recipientUserId = ctx.viewerRole === 'CUSTOMER' ? ctx.driverUserId : ctx.customerUserId;
  const senderName = ctx.viewerRole === 'CUSTOMER' ? ctx.customerName : ctx.driverName;
  try {
    await dispatchNotification({
      recipientUserId,
      category: 'BOOKING',
      eventKey: 'chat.message',
      idempotencyKey: chatNotificationKey(bookingId, recipientUserId, now.getTime()),
      titleKey: 'notifications.events.chatMessageTitle',
      bodyKey: 'notifications.events.chatMessageBody',
      // Never include the message text: lock screens must not leak it.
      params: { name: senderName },
      actionUrl: ctx.viewerRole === 'CUSTOMER' ? '/driver' : `/customer/bookings/${bookingId}`,
      requestedChannels: ['PUSH'],
    });
  } catch {
    // A notification failure must never fail the send.
  }
  return message;
}

export async function getUnreadChatCount(actor: AuthSession, now: Date = new Date()) {
  assertPermission(actor, 'chat:use');
  return countUnreadForUserRepo(actor.userId, now);
}

/** Admin read-only view. Always writes an audit row. Does not mark anything as read. */
export async function adminViewChat(
  adminUserId: string,
  bookingId: string,
  query: ListMessagesQuery,
  now: Date = new Date()
) {
  const ctx = await loadChatContextRepo(bookingId, null, now);
  await writeChatViewedAuditRepo(adminUserId, bookingId);
  const messages = await listMessagesRepo(bookingId, null, {
    after: query.after,
    limit: query.limit ?? CHAT_DEFAULT_PAGE_SIZE,
  });
  return {
    messages: messages.map((m) => ({ ...m, mine: false })),
    chatState: ctx.availability,
    customerName: ctx.customerName,
    driverName: ctx.driverName,
  };
}

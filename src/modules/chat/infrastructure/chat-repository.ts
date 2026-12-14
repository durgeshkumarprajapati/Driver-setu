import type { Prisma } from '@/generated/prisma/client';
import {
  CHAT_HISTORY_RETENTION_MS,
  deriveChatAvailability,
  type ChatAvailability,
} from '@/modules/chat/domain/chat-rules';
import { prisma } from '@/shared/database/prisma';
import { NotFoundError } from '@/shared/errors';

export type ChatViewerRole = 'CUSTOMER' | 'DRIVER';

export interface ChatMessageDto {
  id: string;
  senderRole: ChatViewerRole;
  mine: boolean;
  body: string;
  createdAt: string;
  readAt: string | null;
}

export interface ChatContext {
  bookingId: string;
  viewerRole: ChatViewerRole;
  availability: ChatAvailability;
  customerUserId: string;
  driverUserId: string;
  customerName: string;
  driverName: string;
}

interface MessageRow {
  id: string;
  senderUserId: string;
  senderRole: string;
  body: string;
  createdAt: Date;
  readAt: Date | null;
}

function toDto(row: MessageRow, viewerUserId: string): ChatMessageDto {
  return {
    id: row.id,
    senderRole: row.senderRole === 'DRIVER' ? 'DRIVER' : 'CUSTOMER',
    mine: row.senderUserId === viewerUserId,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt ? row.readAt.toISOString() : null,
  };
}

const MESSAGE_SELECT = {
  id: true,
  senderUserId: true,
  senderRole: true,
  body: true,
  createdAt: true,
  readAt: true,
} as const;

/** Loads the booking facts and works out the viewer's role. Strangers and unknown ids -> 404. */
export async function loadChatContextRepo(
  bookingId: string,
  viewerUserId: string | null,
  now: Date
): Promise<ChatContext> {
  const b = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      status: true,
      respondedAt: true,
      cancelledAt: true,
      scheduledEndAt: true,
      customerUserId: true,
      customer: { select: { fullName: true } },
      driverProfile: {
        select: { userId: true, displayName: true, user: { select: { fullName: true } } },
      },
      trip: { select: { completedAt: true } },
    },
  });
  if (!b) throw new NotFoundError('Chat not found');
  let viewerRole: ChatViewerRole;
  if (viewerUserId === null) {
    viewerRole = 'CUSTOMER'; // admin read-only view; role is irrelevant
  } else if (b.customerUserId === viewerUserId) {
    viewerRole = 'CUSTOMER';
  } else if (b.driverProfile.userId === viewerUserId) {
    viewerRole = 'DRIVER';
  } else {
    throw new NotFoundError('Chat not found');
  }
  const availability = deriveChatAvailability(
    {
      status: b.status,
      respondedAt: b.respondedAt,
      cancelledAt: b.cancelledAt,
      scheduledEndAt: b.scheduledEndAt,
      tripCompletedAt: b.trip?.completedAt ?? null,
    },
    now
  );
  return {
    bookingId: b.id,
    viewerRole,
    availability,
    customerUserId: b.customerUserId,
    driverUserId: b.driverProfile.userId,
    customerName: b.customer.fullName,
    driverName: b.driverProfile.displayName ?? b.driverProfile.user.fullName,
  };
}

export async function listMessagesRepo(
  bookingId: string,
  viewerUserId: string | null,
  opts: { after?: string; limit: number }
): Promise<ChatMessageDto[]> {
  const viewer = viewerUserId ?? '';
  if (opts.after) {
    const cursor = await prisma.bookingMessage.findFirst({
      where: { id: opts.after, bookingId },
      select: { id: true, createdAt: true },
    });
    if (cursor) {
      const rows = await prisma.bookingMessage.findMany({
        where: {
          bookingId,
          OR: [
            { createdAt: { gt: cursor.createdAt } },
            { createdAt: cursor.createdAt, id: { gt: cursor.id } },
          ],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: opts.limit,
        select: MESSAGE_SELECT,
      });
      return rows.map((r) => toDto(r, viewer));
    }
  }
  const rows = await prisma.bookingMessage.findMany({
    where: { bookingId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: opts.limit,
    select: MESSAGE_SELECT,
  });
  return rows.reverse().map((r) => toDto(r, viewer));
}

/** Marks the other party's unread messages as read; returns how many were newly marked. */
export async function markOtherPartyReadRepo(
  bookingId: string,
  viewerUserId: string,
  now: Date
): Promise<number> {
  const res = await prisma.bookingMessage.updateMany({
    where: { bookingId, senderUserId: { not: viewerUserId }, readAt: null },
    data: { readAt: now },
  });
  return res.count;
}

export async function countMessagesRepo(bookingId: string): Promise<number> {
  return prisma.bookingMessage.count({ where: { bookingId } });
}

export async function createMessageRepo(
  bookingId: string,
  sender: { userId: string; role: ChatViewerRole },
  body: string
): Promise<ChatMessageDto> {
  const row = await prisma.bookingMessage.create({
    data: { bookingId, senderUserId: sender.userId, senderRole: sender.role, body },
    select: MESSAGE_SELECT,
  });
  return toDto(row, sender.userId);
}

/** Total unread messages for the user across bookings they take part in (still inside the 30-day window). */
export async function countUnreadForUserRepo(userId: string, now: Date): Promise<number> {
  const where: Prisma.BookingMessageWhereInput = {
    senderUserId: { not: userId },
    readAt: null,
    booking: {
      scheduledEndAt: { gt: new Date(now.getTime() - CHAT_HISTORY_RETENTION_MS) },
      OR: [{ customerUserId: userId }, { driverProfile: { userId } }],
    },
  };
  return prisma.bookingMessage.count({ where });
}

export async function writeChatViewedAuditRepo(adminUserId: string, bookingId: string) {
  await prisma.adminAuditLog.create({
    data: {
      adminUserId,
      action: 'CHAT_VIEWED_BY_ADMIN',
      targetType: 'BOOKING',
      targetId: bookingId,
      metadataJson: { bookingId },
    },
  });
}

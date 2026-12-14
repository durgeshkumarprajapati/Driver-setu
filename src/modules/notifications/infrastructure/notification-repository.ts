import {
  Prisma,
  type NotificationCategory,
  type NotificationDeliveryChannel,
} from '@/generated/prisma/client';
import {
  sanitizeNotificationParams,
  type NotificationDto,
} from '@/modules/notifications/domain/notification-rules';
import { deliverToChannel } from '@/modules/notifications/infrastructure/channel-adapter';
import { resolveEffectivePreference } from '@/modules/notifications/domain/notification-preferences';
import { getRecipientPreferenceContextRepo } from '@/modules/notifications/infrastructure/notification-preference-repository';
import { hasPushSubscriptionRepo } from '@/modules/notifications/infrastructure/push-subscription-repository';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { NotFoundError } from '@/shared/errors';
import { logger } from '@/shared/logger';

export interface DispatchNotificationInput {
  recipientUserId: string;
  category: NotificationCategory;
  eventKey: string;
  idempotencyKey: string;
  titleKey: string;
  bodyKey: string;
  params?: Record<string, string | number | boolean>;
  actionUrl?: string | null;
  requestedChannels?: NotificationDeliveryChannel[];
}

function mapNotification(row: {
  id: string;
  recipientUserId: string;
  category: NotificationCategory;
  eventKey: string;
  titleKey: string;
  bodyKey: string;
  paramsJson: Prisma.JsonValue | null;
  actionUrl: string | null;
  isRead: boolean;
  readAt: Date | null;
  createdAt: Date;
  deliveries: Array<{
    id: string;
    channel: NotificationDeliveryChannel;
    status: 'QUEUED' | 'ATTEMPTED' | 'DELIVERED' | 'FAILED' | 'UNSUPPORTED';
    providerName: string;
    providerMessageId: string | null;
    attempts: number;
    lastError: string | null;
    attemptedAt: Date | null;
    deliveredAt: Date | null;
  }>;
}): NotificationDto {
  const paramsObj =
    row.paramsJson && typeof row.paramsJson === 'object' && !Array.isArray(row.paramsJson)
      ? (row.paramsJson as Record<string, string | number | boolean>)
      : {};

  return {
    id: row.id,
    recipientUserId: row.recipientUserId,
    category: row.category,
    eventKey: row.eventKey,
    titleKey: row.titleKey,
    bodyKey: row.bodyKey,
    params: paramsObj,
    actionUrl: row.actionUrl,
    isRead: row.isRead,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    deliveries: row.deliveries.map((d) => ({
      id: d.id,
      channel: d.channel,
      status: d.status,
      providerName: d.providerName,
      providerMessageId: d.providerMessageId,
      attempts: d.attempts,
      lastError: d.lastError,
      attemptedAt: d.attemptedAt ? d.attemptedAt.toISOString() : null,
      deliveredAt: d.deliveredAt ? d.deliveredAt.toISOString() : null,
    })),
  };
}

interface TargetChannels {
  channels: NotificationDeliveryChannel[];
  /** PUSH / EMAIL channels the recipient has switched off: recorded as skipped, never attempted. */
  skipped: Set<NotificationDeliveryChannel>;
}

async function resolveTargetChannels(
  recipientUserId: string,
  category: NotificationCategory,
  requested?: NotificationDeliveryChannel[]
): Promise<TargetChannels> {
  const channels = new Set<NotificationDeliveryChannel>(['IN_APP']);
  if (requested) {
    for (const c of requested) channels.add(c);
  }

  // One lookup: role, stored per-category preference and legacy customer settings. Falls back to
  // defaults on failure. IN_APP is never subject to preferences.
  const ctx = await getRecipientPreferenceContextRepo(recipientUserId, category);
  const effective = resolveEffectivePreference({
    category,
    isDriver: ctx.isDriver,
    stored: ctx.stored,
    legacy: ctx.legacy,
  });
  const isBookingOrTrip = category === 'BOOKING' || category === 'TRIP';

  // Browser push for booking/trip events, only when the user actually has a subscribed browser.
  // When the user turned push off for this category it is recorded as skipped instead.
  if (isBookingOrTrip) {
    if (!effective.pushEnabled || (await hasPushSubscriptionRepo(recipientUserId))) {
      channels.add('PUSH');
    }
  }

  // Security alerts are locked on and get no extra legacy channels.
  if (category !== 'SECURITY' && ctx.legacy) {
    // Legacy rule: with booking updates off, external channels are suppressed for BOOKING/TRIP
    // (in-app auditability remains). PUSH/EMAIL still appear below as skipped rows.
    const bookingMuted = !ctx.legacy.bookingUpdatesEnabled && isBookingOrTrip;
    if (bookingMuted) {
      channels.delete('SMS');
      channels.delete('WHATSAPP');
    } else {
      if (ctx.legacy.emailNotifications) channels.add('EMAIL');
      if (ctx.legacy.smsNotifications) channels.add('SMS');
      if (ctx.legacy.whatsappNotifications) channels.add('WHATSAPP');
    }
  }

  const skipped = new Set<NotificationDeliveryChannel>();
  if (channels.has('PUSH') && !effective.pushEnabled) skipped.add('PUSH');
  if (channels.has('EMAIL') && !effective.emailEnabled) skipped.add('EMAIL');
  return { channels: Array.from(channels), skipped };
}

export async function dispatchNotificationRepo(
  input: DispatchNotificationInput
): Promise<NotificationDto | null> {
  const safeParams = sanitizeNotificationParams(input.params);
  const { channels, skipped } = await resolveTargetChannels(
    input.recipientUserId,
    input.category,
    input.requestedChannels
  );

  try {
    const created = await withSerializableRetry(() =>
      prisma.notification.create({
        data: {
          recipientUserId: input.recipientUserId,
          category: input.category,
          eventKey: input.eventKey,
          idempotencyKey: input.idempotencyKey,
          titleKey: input.titleKey,
          bodyKey: input.bodyKey,
          paramsJson: safeParams as Prisma.InputJsonValue,
          actionUrl: input.actionUrl ?? null,
          deliveries: {
            create: channels.map((channel) => ({
              channel,
              ...(skipped.has(channel)
                ? {
                    status: 'UNSUPPORTED' as const,
                    providerName: 'preference-disabled',
                    lastError: 'Recipient turned this channel off for this notification category.',
                  }
                : {
                    status: 'QUEUED' as const,
                    providerName: channel === 'IN_APP' ? 'postgresql-in-app' : 'pending',
                  }),
            })),
          },
        },
        include: { deliveries: true },
      })
    );

    // Attempt synchronous channel delivery (serverless-safe, no background worker required)
    const now = new Date();
    for (const del of created.deliveries) {
      if (skipped.has(del.channel)) continue;
      const result = await deliverToChannel({
        notificationId: created.id,
        recipientUserId: input.recipientUserId,
        channel: del.channel,
        eventKey: input.eventKey,
        titleKey: input.titleKey,
        bodyKey: input.bodyKey,
        params: safeParams,
        actionUrl: input.actionUrl ?? null,
      });

      await prisma.notificationDelivery.update({
        where: { id: del.id },
        data: {
          status: result.status,
          providerName: result.providerName,
          providerMessageId: result.providerMessageId,
          attempts: { increment: 1 },
          lastError: result.error,
          attemptedAt: now,
          deliveredAt: result.status === 'DELIVERED' ? now : null,
        },
      });
    }

    const finalRow = await prisma.notification.findUnique({
      where: { id: created.id },
      include: { deliveries: true },
    });

    return finalRow ? mapNotification(finalRow) : mapNotification(created);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      // Idempotent duplicate event suppressed safely
      const existing = await prisma.notification.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { deliveries: true },
      });
      return existing ? mapNotification(existing) : null;
    }
    logger.warn('Notification dispatch failed without breaking domain transaction', {
      eventKey: input.eventKey,
      idempotencyKey: input.idempotencyKey,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return null;
  }
}

export async function listUserNotificationsRepo(
  userId: string,
  options: { limit: number; cursor?: string; unreadOnly?: boolean }
): Promise<{
  notifications: NotificationDto[];
  unreadCount: number;
  nextCursor: string | null;
}> {
  const where: Prisma.NotificationWhereInput = {
    recipientUserId: userId,
    ...(options.unreadOnly ? { isRead: false } : {}),
  };

  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      take: options.limit + 1,
      ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { deliveries: true },
    }),
    prisma.notification.count({
      where: { recipientUserId: userId, isRead: false },
    }),
  ]);

  const hasMore = rows.length > options.limit;
  const pageRows = hasMore ? rows.slice(0, options.limit) : rows;
  const nextCursor = hasMore ? (pageRows[pageRows.length - 1]?.id ?? null) : null;

  return {
    notifications: pageRows.map(mapNotification),
    unreadCount,
    nextCursor,
  };
}

export async function getUnreadNotificationCountRepo(userId: string): Promise<number> {
  return prisma.notification.count({
    where: { recipientUserId: userId, isRead: false },
  });
}

export async function markNotificationReadRepo(
  userId: string,
  notificationId: string
): Promise<NotificationDto> {
  const existing = await prisma.notification.findFirst({
    where: { id: notificationId, recipientUserId: userId },
    include: { deliveries: true },
  });
  if (!existing) {
    throw new NotFoundError('Notification not found');
  }
  if (existing.isRead) {
    return mapNotification(existing);
  }
  const updated = await prisma.notification.update({
    where: { id: existing.id },
    data: { isRead: true, readAt: new Date() },
    include: { deliveries: true },
  });
  return mapNotification(updated);
}

export async function markAllNotificationsReadRepo(userId: string): Promise<number> {
  const res = await prisma.notification.updateMany({
    where: { recipientUserId: userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return res.count;
}

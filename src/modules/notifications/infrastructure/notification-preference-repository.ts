import type { NotificationCategory } from '@/generated/prisma/client';
import {
  buildPreferenceMatrix,
  isCategoryLocked,
  type ChannelPreference,
  type EffectivePreference,
  type LegacyNotificationSettings,
} from '@/modules/notifications/domain/notification-preferences';
import type { UpdateNotificationPreferencesInput } from '@/modules/notifications/validation/notification-preferences-schema';
import { prisma } from '@/shared/database/prisma';
import { ValidationError } from '@/shared/errors';
import { logger } from '@/shared/logger';

export interface NotificationPreferencesDto {
  isDriver: boolean;
  preferences: EffectivePreference[];
}

/** Everything dispatch needs to decide the push/email channels for one recipient + category. */
export interface RecipientPreferenceContext {
  isDriver: boolean;
  stored: ChannelPreference | null;
  legacy:
    | (LegacyNotificationSettings & { smsNotifications: boolean; whatsappNotifications: boolean })
    | null;
}

/**
 * One query (with nested selects) for the recipient's role, stored preference for the category and
 * legacy customer settings. Never throws: on failure the caller falls back to defaults so that
 * notification creation is never blocked.
 */
export async function getRecipientPreferenceContextRepo(
  userId: string,
  category: NotificationCategory
): Promise<RecipientPreferenceContext> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        roleAssignments: { select: { role: true } },
        notificationPreferences: {
          where: { category },
          select: { pushEnabled: true, emailEnabled: true },
          take: 1,
        },
        customerProfile: {
          select: {
            preferences: {
              select: {
                emailNotifications: true,
                smsNotifications: true,
                whatsappNotifications: true,
                bookingUpdatesEnabled: true,
              },
            },
          },
        },
      },
    });
    return {
      isDriver: user?.roleAssignments.some((r) => r.role === 'DRIVER') ?? false,
      stored: user?.notificationPreferences[0] ?? null,
      legacy: user?.customerProfile?.preferences ?? null,
    };
  } catch (err) {
    logger.warn('Notification preference lookup failed; using defaults', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return { isDriver: false, stored: null, legacy: null };
  }
}

export async function getNotificationPreferencesRepo(
  userId: string
): Promise<NotificationPreferencesDto> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      roleAssignments: { select: { role: true } },
      notificationPreferences: {
        select: { category: true, pushEnabled: true, emailEnabled: true },
      },
      customerProfile: {
        select: {
          preferences: { select: { emailNotifications: true, bookingUpdatesEnabled: true } },
        },
      },
    },
  });
  const isDriver = user.roleAssignments.some((r) => r.role === 'DRIVER');
  return {
    isDriver,
    preferences: buildPreferenceMatrix({
      isDriver,
      stored: user.notificationPreferences,
      legacy: user.customerProfile?.preferences ?? null,
    }),
  };
}

export async function updateNotificationPreferencesRepo(
  userId: string,
  input: UpdateNotificationPreferencesInput
): Promise<NotificationPreferencesDto> {
  const roles = await prisma.userRoleAssignment.findMany({
    where: { userId },
    select: { role: true },
  });
  const isDriver = roles.some((r) => r.role === 'DRIVER');

  // Locked categories can never be switched off (enforced here, not just in the UI).
  for (const item of input.preferences) {
    if (
      isCategoryLocked(item.category, isDriver) &&
      (item.pushEnabled === false || item.emailEnabled === false)
    ) {
      throw new ValidationError(
        `${item.category} notifications cannot be turned off for your account`,
        { category: item.category }
      );
    }
  }

  await prisma.$transaction(
    input.preferences
      .filter((item) => !isCategoryLocked(item.category, isDriver)) // locked + "on" is a no-op
      .map((item) =>
        prisma.notificationPreference.upsert({
          where: { userId_category: { userId, category: item.category } },
          create: {
            userId,
            category: item.category,
            ...(item.pushEnabled !== undefined ? { pushEnabled: item.pushEnabled } : {}),
            ...(item.emailEnabled !== undefined ? { emailEnabled: item.emailEnabled } : {}),
            // A new row must not flip the unspecified channel away from this category's default.
            ...(item.category === 'OFFER'
              ? {
                  pushEnabled: item.pushEnabled ?? false,
                  emailEnabled: item.emailEnabled ?? false,
                }
              : {}),
          },
          update: {
            ...(item.pushEnabled !== undefined ? { pushEnabled: item.pushEnabled } : {}),
            ...(item.emailEnabled !== undefined ? { emailEnabled: item.emailEnabled } : {}),
          },
        })
      )
  );

  return getNotificationPreferencesRepo(userId);
}

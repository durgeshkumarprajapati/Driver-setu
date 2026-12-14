import type {
  NotificationCategory,
  NotificationDeliveryChannel,
  NotificationDeliveryStatus,
} from '@/generated/prisma/client';

export interface NotificationDeliveryDto {
  id: string;
  channel: NotificationDeliveryChannel;
  status: NotificationDeliveryStatus;
  providerName: string;
  providerMessageId: string | null;
  attempts: number;
  lastError: string | null;
  attemptedAt: string | null;
  deliveredAt: string | null;
}

export interface NotificationDto {
  id: string;
  recipientUserId: string;
  category: NotificationCategory;
  eventKey: string;
  titleKey: string;
  bodyKey: string;
  params: Record<string, string | number | boolean>;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  deliveries: NotificationDeliveryDto[];
}

const SENSITIVE_PARAM_KEYS = /otp|token|secret|password|cvv|pin|signature|hash/i;

/**
 * Strips sensitive keys from notification interpolation params so OTPs,
 * tokens, and secrets can never leak into ordinary notification records.
 */
export function sanitizeNotificationParams(
  raw?: Record<string, string | number | boolean>
): Record<string, string | number | boolean> {
  if (!raw) return {};
  const clean: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (SENSITIVE_PARAM_KEYS.test(k)) {
      continue;
    }
    clean[k] = v;
  }
  return clean;
}

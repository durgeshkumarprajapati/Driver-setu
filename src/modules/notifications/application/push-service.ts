import type { PushSubscriptionInput } from '@/modules/notifications/domain/push-rules';
import { deliverPushNotification } from '@/modules/notifications/infrastructure/push-delivery';
import {
  deletePushSubscriptionRepo,
  upsertPushSubscriptionRepo,
} from '@/modules/notifications/infrastructure/push-subscription-repository';
import { getVapidStatus } from '@/modules/notifications/infrastructure/web-push-sender';
import { AppError, ConflictError } from '@/shared/errors';

/** What the browser needs to subscribe. Only the PUBLIC key is ever exposed. */
export function getPushClientConfig(): { configured: boolean; publicKey: string | null } {
  const status = getVapidStatus();
  return status.configured
    ? { configured: true, publicKey: status.config.publicKey }
    : { configured: false, publicKey: null };
}

export async function savePushSubscription(
  userId: string,
  input: PushSubscriptionInput,
  userAgent: string | null
): Promise<void> {
  if (!getVapidStatus().configured) {
    throw new AppError('INTERNAL_ERROR', 'Browser push is not configured on this server', 503);
  }
  await upsertPushSubscriptionRepo(userId, input, userAgent);
}

export async function removePushSubscription(userId: string, endpoint: string): Promise<void> {
  await deletePushSubscriptionRepo(userId, endpoint);
}

/**
 * Sends a real push to the caller's own subscribed browsers so they can verify the whole chain
 * (permission -> subscription -> VAPID -> push service -> service worker). Not stored as a
 * notification row. Reports exactly what the push services answered.
 */
export async function sendTestPush(
  userId: string
): Promise<{ sent: number; failed: number; total: number }> {
  if (!getVapidStatus().configured) {
    throw new AppError('INTERNAL_ERROR', 'Browser push is not configured on this server', 503);
  }
  const outcome = await deliverPushNotification({
    recipientUserId: userId,
    eventKey: 'push.test',
    titleKey: 'notifications.events.pushTestTitle',
    bodyKey: 'notifications.events.pushTestBody',
    params: {},
    actionUrl: '/',
  });
  if (outcome.status === 'UNSUPPORTED') {
    throw new ConflictError(
      'No subscribed browser found. Enable notifications on this device first.'
    );
  }
  return { sent: outcome.sent, failed: outcome.failed, total: outcome.total };
}

import type { NotificationDeliveryStatus } from '@/generated/prisma/client';
import { buildPushPayload, resolvePushLocale } from '@/modules/notifications/domain/push-rules';
import { renderNotificationText } from '@/modules/notifications/infrastructure/notification-text';
import {
  getVapidStatus,
  sendWebPush,
  type PushSendResult,
  type StoredPushSubscription,
  type VapidConfig,
  type VapidStatus,
} from '@/modules/notifications/infrastructure/web-push-sender';
import { logger } from '@/shared/logger';

export interface PushDeliveryRequest {
  recipientUserId: string;
  eventKey: string;
  titleKey: string;
  bodyKey: string;
  params: Record<string, string | number | boolean>;
  actionUrl?: string | null;
  notificationId?: string;
}

export interface PushDeliveryOutcome {
  status: NotificationDeliveryStatus;
  providerName: string;
  providerMessageId: string | null;
  error: string | null;
  sent: number;
  failed: number;
  total: number;
}

export interface PushDeliveryDeps {
  getStatus: () => VapidStatus;
  listSubscriptions: (userId: string) => Promise<StoredPushSubscription[]>;
  recordResult: (id: string, r: { ok: boolean; gone: boolean }) => Promise<void>;
  getUserLocale: (userId: string) => Promise<string | null>;
  render: typeof renderNotificationText;
  send: (
    sub: StoredPushSubscription,
    payload: ReturnType<typeof buildPushPayload>,
    config: VapidConfig
  ) => Promise<PushSendResult>;
}

/**
 * Production dependencies. Loaded lazily so this module (and its pure logic) can be imported and
 * unit-tested without a database connection.
 */
async function loadDefaultDeps(): Promise<PushDeliveryDeps> {
  const [{ listPushSubscriptionsRepo, recordPushResultRepo }, { prisma }] = await Promise.all([
    import('@/modules/notifications/infrastructure/push-subscription-repository'),
    import('@/shared/database/prisma'),
  ]);
  return {
    getStatus: () => getVapidStatus(),
    listSubscriptions: listPushSubscriptionsRepo,
    recordResult: recordPushResultRepo,
    getUserLocale: async (userId) =>
      (await prisma.user.findUnique({ where: { id: userId }, select: { preferredLocale: true } }))
        ?.preferredLocale ?? null,
    render: renderNotificationText,
    send: (sub, payload, config) => sendWebPush(sub, payload, config),
  };
}

/**
 * Pushes one notification to every browser the recipient has subscribed.
 * Honest status mapping:
 *  - UNSUPPORTED: VAPID not configured, or the user has no subscription (nothing was attempted)
 *  - DELIVERED:   at least one browser vendor push service ACCEPTED the message (HTTP 2xx)
 *  - FAILED:      every attempt was rejected or errored
 * Dead subscriptions (404/410) are deleted. Never throws.
 */
export async function deliverPushNotification(
  req: PushDeliveryRequest,
  depsOverride?: PushDeliveryDeps
): Promise<PushDeliveryOutcome> {
  const empty = { sent: 0, failed: 0, total: 0, providerMessageId: null };
  try {
    const deps = depsOverride ?? (await loadDefaultDeps());
    const status = deps.getStatus();
    if (!status.configured) {
      return {
        ...empty,
        status: 'UNSUPPORTED',
        providerName: 'webpush-unconfigured',
        error: status.reason,
      };
    }

    const subscriptions = await deps.listSubscriptions(req.recipientUserId);
    if (subscriptions.length === 0) {
      return {
        ...empty,
        status: 'UNSUPPORTED',
        providerName: 'webpush-no-subscription',
        error: 'Recipient has no browser push subscription.',
      };
    }

    const locale = resolvePushLocale(await deps.getUserLocale(req.recipientUserId));
    const text = await deps.render(locale, req.titleKey, req.bodyKey, req.params);
    const payload = buildPushPayload({
      title: text.title,
      body: text.body,
      locale,
      actionUrl: req.actionUrl,
      tag: req.eventKey,
      notificationId: req.notificationId,
    });

    const results = await Promise.all(
      subscriptions.map(async (sub) => {
        const result = await deps.send(sub, payload, status.config);
        await deps.recordResult(sub.id, { ok: result.ok, gone: result.gone });
        return result;
      })
    );

    const sent = results.filter((r) => r.ok).length;
    const failed = results.length - sent;
    if (sent > 0) {
      return {
        status: 'DELIVERED',
        providerName: 'webpush',
        providerMessageId: `${sent}/${results.length} endpoints accepted`,
        error: failed > 0 ? `${failed} endpoint(s) failed` : null,
        sent,
        failed,
        total: results.length,
      };
    }

    const codes = [...new Set(results.map((r) => r.statusCode ?? 'network'))].join(',');
    logger.warn('Web Push: all endpoints failed', {
      eventKey: req.eventKey,
      total: results.length,
      statusCodes: codes,
    });
    return {
      status: 'FAILED',
      providerName: 'webpush',
      providerMessageId: null,
      error: `All ${results.length} push endpoint(s) failed (${codes})`,
      sent: 0,
      failed,
      total: results.length,
    };
  } catch (err) {
    logger.warn('Web Push delivery error', {
      eventKey: req.eventKey,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return {
      ...empty,
      status: 'FAILED',
      providerName: 'webpush',
      error: 'Unexpected push delivery error',
    };
  }
}

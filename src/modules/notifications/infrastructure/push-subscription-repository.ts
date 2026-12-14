import { prisma } from '@/shared/database/prisma';
import {
  MAX_PUSH_FAILURES,
  MAX_PUSH_SUBSCRIPTIONS_PER_USER,
  type PushSubscriptionInput,
} from '@/modules/notifications/domain/push-rules';
import type { StoredPushSubscription } from '@/modules/notifications/infrastructure/web-push-sender';

/**
 * Stores (or refreshes) a browser's subscription. The endpoint is unique, so if the same browser
 * signs in as a different user the row moves to that user: pushes always follow the current login.
 */
export async function upsertPushSubscriptionRepo(
  userId: string,
  input: PushSubscriptionInput,
  userAgent: string | null
): Promise<{ id: string }> {
  const saved = await prisma.pushSubscription.upsert({
    where: { endpoint: input.endpoint },
    create: {
      userId,
      endpoint: input.endpoint,
      p256dhKey: input.keys.p256dh,
      authKey: input.keys.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
    },
    update: {
      userId,
      p256dhKey: input.keys.p256dh,
      authKey: input.keys.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
      failureCount: 0,
    },
    select: { id: true },
  });

  // Bound growth: keep the newest MAX per user
  const excess = await prisma.pushSubscription.findMany({
    where: { userId },
    orderBy: { updatedAt: 'desc' },
    skip: MAX_PUSH_SUBSCRIPTIONS_PER_USER,
    select: { id: true },
  });
  if (excess.length > 0) {
    await prisma.pushSubscription.deleteMany({ where: { id: { in: excess.map((e) => e.id) } } });
  }
  return saved;
}

/** Ownership-scoped: a user can only remove their own subscription. */
export async function deletePushSubscriptionRepo(
  userId: string,
  endpoint: string
): Promise<number> {
  const res = await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  return res.count;
}

export async function listPushSubscriptionsRepo(userId: string): Promise<StoredPushSubscription[]> {
  return prisma.pushSubscription.findMany({
    where: { userId },
    orderBy: { updatedAt: 'desc' },
    select: { id: true, endpoint: true, p256dhKey: true, authKey: true },
  });
}

export async function hasPushSubscriptionRepo(userId: string): Promise<boolean> {
  return (await prisma.pushSubscription.count({ where: { userId } })) > 0;
}

/** Updates health after a send: success resets failures; 404/410 deletes; repeated failures prune. */
export async function recordPushResultRepo(
  id: string,
  result: { ok: boolean; gone: boolean }
): Promise<void> {
  const now = new Date();
  if (result.ok) {
    await prisma.pushSubscription
      .update({ where: { id }, data: { lastSuccessAt: now, failureCount: 0 } })
      .catch(() => undefined);
    return;
  }
  if (result.gone) {
    await prisma.pushSubscription.deleteMany({ where: { id } });
    return;
  }
  const row = await prisma.pushSubscription
    .update({
      where: { id },
      data: { failureCount: { increment: 1 }, lastFailureAt: now },
      select: { failureCount: true },
    })
    .catch(() => null);
  if (row && row.failureCount >= MAX_PUSH_FAILURES) {
    await prisma.pushSubscription.deleteMany({ where: { id } });
  }
}

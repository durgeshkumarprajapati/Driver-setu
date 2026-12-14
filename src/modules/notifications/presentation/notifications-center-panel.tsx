'use client';

import { useState } from 'react';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { NotificationDto } from '@/modules/notifications/domain/notification-rules';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface NotificationsCenterPanelProps {
  initialNotifications: NotificationDto[];
  initialUnreadCount: number;
  initialNextCursor: string | null;
  preferencesHref?: string;
}

export function NotificationsCenterPanel({
  initialNotifications,
  initialUnreadCount,
  initialNextCursor,
  preferencesHref,
}: NotificationsCenterPanelProps) {
  const t = useTranslations('notifications');
  const tRoot = useTranslations();

  const [items, setItems] = useState<NotificationDto[]>(initialNotifications);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  async function loadFilter(onlyUnread: boolean) {
    setUnreadOnly(onlyUnread);
    const res = await fetch(`/api/notifications?limit=20&unreadOnly=${onlyUnread}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const json = (await res.json()) as {
        notifications: NotificationDto[];
        unreadCount: number;
        nextCursor: string | null;
      };
      setItems(json.notifications);
      setUnreadCount(json.unreadCount);
      setNextCursor(json.nextCursor);
    }
  }

  async function handleLoadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/notifications?limit=20&cursor=${encodeURIComponent(nextCursor)}&unreadOnly=${unreadOnly}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          notifications: NotificationDto[];
          unreadCount: number;
          nextCursor: string | null;
        };
        setItems((prev) => [...prev, ...json.notifications]);
        setUnreadCount(json.unreadCount);
        setNextCursor(json.nextCursor);
      }
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleMarkRead(id: string) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/notifications/${id}/read`, { method: 'POST' });
      if (res.ok) {
        setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
        setUnreadCount((c) => Math.max(0, c - 1));
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    setBusyId('ALL');
    try {
      const res = await fetch('/api/notifications/read-all', { method: 'POST' });
      if (res.ok) {
        setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setUnreadCount(0);
      }
    } finally {
      setBusyId(null);
    }
  }

  function resolveMessage(key: string, params: Record<string, string | number | boolean>) {
    try {
      return tRoot(key as Parameters<typeof tRoot>[0], params as Record<string, string | number>);
    } catch {
      return key;
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-primary" />
            <span>{t('pageTitle')}</span>
            <Badge variant={unreadCount > 0 ? 'gold' : 'outline'}>
              {t('unreadCountLabel')}: {unreadCount}
            </Badge>
          </CardTitle>
          <CardDescription>{t('pageSubtitle')}</CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={unreadOnly ? 'outline' : 'default'}
            onClick={() => loadFilter(false)}
          >
            {t('allTab')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={unreadOnly ? 'default' : 'outline'}
            onClick={() => loadFilter(true)}
          >
            {t('unreadOnly')}
          </Button>
          {unreadCount > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyId === 'ALL'}
              onClick={handleMarkAllRead}
            >
              <CheckCheck className="h-4 w-4 me-1.5" />
              <span>{t('markAllRead')}</span>
            </Button>
          ) : null}
          {preferencesHref ? (
            <Button asChild size="sm" variant="ghost">
              <Link href={preferencesHref}>{t('preferencesLink')}</Link>
            </Button>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {items.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <Bell className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
            <p className="font-semibold text-foreground">{t('emptyTitle')}</p>
            <p className="text-sm text-muted-foreground">{t('emptyDesc')}</p>
          </div>
        ) : (
          <>
            {items.map((n) => (
              <div
                key={n.id}
                className={`rounded-lg border p-4 flex flex-wrap items-start justify-between gap-3 ${
                  n.isRead ? 'border-border bg-surface-white' : 'border-primary/40 bg-primary/5'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{n.category}</Badge>
                    <p className="font-semibold text-primary">
                      {resolveMessage(n.titleKey, n.params)}
                    </p>
                  </div>
                  <p className="text-sm text-foreground">{resolveMessage(n.bodyKey, n.params)}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                    <span className="font-mono">{n.createdAt}</span>
                    {n.deliveries.map((d) => (
                      <Badge key={d.id} variant="outline" className="text-[10px]">
                        {d.channel}: {d.status}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {n.actionUrl ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href={n.actionUrl}>
                        <ExternalLink className="h-3.5 w-3.5 me-1" />
                        <span>View</span>
                      </Link>
                    </Button>
                  ) : null}
                  {!n.isRead ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyId === n.id}
                      onClick={() => handleMarkRead(n.id)}
                    >
                      {t('markRead')}
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}

            {nextCursor ? (
              <div className="pt-2 text-center">
                <Button
                  type="button"
                  variant="outline"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                >
                  {t('loadMore')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

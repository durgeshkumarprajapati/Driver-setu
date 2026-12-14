'use client';

import { useState } from 'react';
import { Shield } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { UnifiedAuditLogDto } from '@/modules/administration/infrastructure/admin-repository';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface AdminAuditPanelProps {
  initialLogs: UnifiedAuditLogDto[];
  initialNextCursor: string | null;
}

export function AdminAuditPanel({ initialLogs, initialNextCursor }: AdminAuditPanelProps) {
  const t = useTranslations('audit');
  const tNotif = useTranslations('notifications');
  const [logs, setLogs] = useState<UnifiedAuditLogDto[]>(initialLogs);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loadingMore, setLoadingMore] = useState(false);

  async function handleLoadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/admin/audit-logs?limit=50&cursor=${encodeURIComponent(nextCursor)}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          logs: UnifiedAuditLogDto[];
          nextCursor: string | null;
        };
        setLogs((prev) => [...prev, ...json.logs]);
        setNextCursor(json.nextCursor);
      }
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-primary" />
          <span>{t('pageTitle')}</span>
        </CardTitle>
        <CardDescription>{t('pageSubtitle')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {logs.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">{t('emptyLogs')}</p>
        ) : (
          <>
            <ul className="divide-y divide-border text-sm">
              {logs.map((log) => (
                <li
                  key={`${log.source}-${log.id}`}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{log.source}</Badge>
                      <span className="font-mono text-xs font-semibold text-primary">
                        {log.action}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">
                      {log.targetType}: {log.targetId} · {log.createdAt}
                    </p>
                  </div>
                  <Badge variant={log.outcome === 'SUCCESS' ? 'success' : 'destructive'}>
                    {log.outcome}
                  </Badge>
                </li>
              ))}
            </ul>

            {nextCursor ? (
              <div className="text-center pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                >
                  {tNotif('loadMore')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

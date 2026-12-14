'use client';

import { useState } from 'react';
import { Check, ExternalLink, ShieldCheck, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { istDateKey } from '@/modules/driver/domain/document-expiry';
import type { AdminKycQueueItemDto } from '@/modules/administration/infrastructure/admin-repository';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface AdminKycPanelProps {
  initialQueue: AdminKycQueueItemDto[];
}

export function AdminKycPanel({ initialQueue }: AdminKycPanelProps) {
  const t = useTranslations('admin');
  const tKyc = useTranslations('kyc');
  const tExp = useTranslations('docExpiry');
  const tFiles = useTranslations('kycFiles');
  const locale = useLocale();
  const [queue, setQueue] = useState<AdminKycQueueItemDto[]>(initialQueue);
  const [filter, setFilter] = useState<'ALL' | 'ATTENTION'>('ALL');
  const [expiryById, setExpiryById] = useState<Record<string, string>>({});
  const todayKey = istDateKey(new Date());
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(
      new Date(iso)
    );
  const needsAttention = (i: AdminKycQueueItemDto) =>
    i.status === 'EXPIRED' ||
    (i.status === 'APPROVED' && (i.expiry === 'EXPIRING_SOON' || i.expiry === 'EXPIRED'));
  const visibleQueue = filter === 'ATTENTION' ? queue.filter(needsAttention) : queue;

  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleReview(documentId: string, decision: 'APPROVED' | 'REJECTED') {
    setBusyId(documentId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const reason = notesById[documentId]?.trim();
      const expiry = expiryById[documentId];
      const res = await fetch(`/api/admin/kyc/${documentId}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          ...(reason ? { rejectionReason: reason } : {}),
          ...(expiry ? { expiresAt: expiry } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        document?: AdminKycQueueItemDto;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.document) {
        setErrorMsg(json?.error?.message ?? t('reviewError'));
        return;
      }

      setQueue((prev) => prev.map((item) => (item.id === documentId ? json.document! : item)));
      setSuccessMsg(t('reviewSuccess'));
    } catch {
      setErrorMsg(t('reviewError'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" />
          <span>{t('kycTitle')}</span>
        </CardTitle>
        <CardDescription>{t('kycSubtitle')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {errorMsg ? (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {errorMsg}
          </p>
        ) : null}
        {successMsg ? (
          <p
            role="status"
            className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700"
          >
            {successMsg}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="kyc-filter" className="text-sm font-medium text-foreground">
            {tExp('filterLabel')}
          </label>
          <select
            id="kyc-filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value as 'ALL' | 'ATTENTION')}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value="ALL">{tExp('filterAll')}</option>
            <option value="ATTENTION">{tExp('filterAttention')}</option>
          </select>
        </div>

        {visibleQueue.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            {filter === 'ATTENTION' ? tExp('filterEmpty') : t('kycEmpty')}
          </p>
        ) : (
          <div className="space-y-3">
            {visibleQueue.map((item) => (
              <div key={item.id} className="rounded-lg border border-border p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-semibold text-primary">
                      {item.driverName}
                      {item.primaryCity ? ` · ${item.primaryCity}` : ''}
                    </p>
                    <p className="text-sm text-foreground">
                      {tKyc(`type${item.documentType}`)} ·{' '}
                      <span className="font-mono text-xs">{item.documentNumberMasked}</span>
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground break-all">
                      {item.storageKey} · {item.mimeType}
                    </p>
                    <p
                      data-testid={`admin-kyc-expiry-${item.id}`}
                      className="text-xs text-muted-foreground"
                    >
                      {item.expiresAt
                        ? tExp(item.expiry === 'EXPIRED' ? 'expiredOn' : 'expiresOn', {
                            date: formatDate(item.expiresAt),
                          })
                        : tExp('noExpiry')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {item.hasFile ? (
                      <a
                        href={`/api/admin/kyc/documents/${item.id}/file`}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid={`admin-kyc-view-${item.id}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input bg-background px-3 text-xs font-medium text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{tFiles('viewDocument')}</span>
                      </a>
                    ) : (
                      <Badge variant="outline" data-testid={`admin-kyc-legacy-${item.id}`}>
                        {tFiles('legacyNoFile')}
                      </Badge>
                    )}
                    <Badge variant="outline">
                      {t('onboardingStatus')}: {item.onboardingStatus}
                    </Badge>
                    {item.status === 'APPROVED' && item.expiry === 'EXPIRING_SOON' ? (
                      <Badge variant="gold">{tExp('badgeExpiringSoon')}</Badge>
                    ) : null}
                    <Badge
                      variant={
                        item.status === 'APPROVED'
                          ? 'success'
                          : item.status === 'REJECTED' || item.status === 'EXPIRED'
                            ? 'destructive'
                            : 'gold'
                      }
                    >
                      {item.status === 'EXPIRED'
                        ? tExp('badgeExpired')
                        : tKyc(`status${item.status}`)}
                    </Badge>
                  </div>
                </div>

                {item.status === 'PENDING' ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <div className="flex items-center gap-1.5">
                      <label
                        htmlFor={`kyc-expiry-${item.id}`}
                        className="text-xs font-medium text-muted-foreground"
                      >
                        {tExp('adminCorrectExpiry')}
                      </label>
                      <Input
                        id={`kyc-expiry-${item.id}`}
                        type="date"
                        min={todayKey}
                        value={expiryById[item.id] ?? ''}
                        onChange={(e) =>
                          setExpiryById((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        className="w-40"
                      />
                    </div>
                    <Input
                      value={notesById[item.id] ?? ''}
                      onChange={(e) =>
                        setNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder={t('notesPlaceholder')}
                      className="flex-1 min-w-[220px]"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyId === item.id}
                      onClick={() => handleReview(item.id, 'APPROVED')}
                    >
                      <Check className="h-3.5 w-3.5 me-1.5" />
                      <span>{t('approveButton')}</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={busyId === item.id}
                      onClick={() => handleReview(item.id, 'REJECTED')}
                    >
                      <X className="h-3.5 w-3.5 me-1.5" />
                      <span>{t('rejectButton')}</span>
                    </Button>
                  </div>
                ) : item.rejectionReason ? (
                  <p className="text-xs text-destructive">
                    {tKyc('rejectionReasonLabel')}: {item.rejectionReason}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

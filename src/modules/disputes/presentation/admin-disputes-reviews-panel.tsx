'use client';

import { useState } from 'react';
import { MessageSquareWarning, Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { TripDisputeDto, TripReviewDto } from '@/modules/disputes/domain/dispute-rules';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface AdminDisputesReviewsPanelProps {
  initialDisputes: TripDisputeDto[];
  initialReviews: TripReviewDto[];
}

export function AdminDisputesReviewsPanel({
  initialDisputes,
  initialReviews,
}: AdminDisputesReviewsPanelProps) {
  const t = useTranslations('disputes');
  const [tab, setTab] = useState<'DISPUTES' | 'REVIEWS'>('DISPUTES');
  const [disputes, setDisputes] = useState<TripDisputeDto[]>(initialDisputes);
  const [reviews, setReviews] = useState<TripReviewDto[]>(initialReviews);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function updateDispute(
    disputeId: string,
    status: 'UNDER_REVIEW' | 'RESOLVED' | 'DISMISSED'
  ) {
    setBusyId(disputeId);
    setMsg(null);
    setErr(null);
    try {
      const resolutionNote = notesById[disputeId]?.trim();
      const res = await fetch(`/api/admin/disputes/${disputeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          assignToSelf: true,
          ...(resolutionNote ? { resolutionNote } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        dispute?: TripDisputeDto;
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.dispute) {
        setErr(json?.error?.message ?? t('disputeError'));
        return;
      }
      setDisputes((prev) => prev.map((d) => (d.id === disputeId ? json.dispute! : d)));
      setMsg(t('disputeUpdated'));
    } finally {
      setBusyId(null);
    }
  }

  async function moderateReview(
    reviewId: string,
    moderationStatus: 'PUBLISHED' | 'FLAGGED' | 'HIDDEN'
  ) {
    setBusyId(reviewId);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch(`/api/admin/reviews/${reviewId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moderationStatus }),
      });
      const json = (await res.json().catch(() => null)) as {
        review?: TripReviewDto;
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.review) {
        setErr(json?.error?.message ?? t('reviewError'));
        return;
      }
      setReviews((prev) => prev.map((r) => (r.id === reviewId ? json.review! : r)));
      setMsg(t('reviewModerated'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <CardTitle>{t('adminPageTitle')}</CardTitle>
          <CardDescription>{t('adminPageSubtitle')}</CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={tab === 'DISPUTES' ? 'default' : 'outline'}
            onClick={() => setTab('DISPUTES')}
          >
            <MessageSquareWarning className="h-4 w-4 me-1.5" />
            <span>
              {t('disputesTab')} ({disputes.length})
            </span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tab === 'REVIEWS' ? 'default' : 'outline'}
            onClick={() => setTab('REVIEWS')}
          >
            <Star className="h-4 w-4 me-1.5" />
            <span>
              {t('reviewsTab')} ({reviews.length})
            </span>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {err ? (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {err}
          </p>
        ) : null}
        {msg ? (
          <p
            role="status"
            className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700"
          >
            {msg}
          </p>
        ) : null}

        {tab === 'DISPUTES' ? (
          disputes.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">{t('emptyDisputes')}</p>
          ) : (
            <div className="space-y-3">
              {disputes.map((d) => (
                <div key={d.id} className="rounded-lg border border-border p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <p className="font-mono text-xs text-muted-foreground">
                        {d.disputeRef} · {d.bookingRef}
                      </p>
                      <p className="font-semibold text-primary">
                        {d.raisedByName} ({d.raisedByRole}) · {t(`cat${d.category}`)}
                      </p>
                      <p className="text-sm text-foreground">{d.description}</p>
                      {d.evidenceRef ? (
                        <p className="font-mono text-xs text-muted-foreground">
                          Ref: {d.evidenceRef}
                        </p>
                      ) : null}
                    </div>
                    <Badge
                      variant={
                        d.status === 'RESOLVED'
                          ? 'success'
                          : d.status === 'DISMISSED'
                            ? 'destructive'
                            : 'gold'
                      }
                    >
                      {t(`status${d.status}`)}
                    </Badge>
                  </div>

                  {d.status === 'OPEN' || d.status === 'UNDER_REVIEW' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={notesById[d.id] ?? ''}
                        onChange={(e) =>
                          setNotesById((prev) => ({ ...prev, [d.id]: e.target.value }))
                        }
                        placeholder={t('resolutionNotePlaceholder')}
                        className="flex-1 min-w-[220px]"
                      />
                      {d.status === 'OPEN' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId === d.id}
                          onClick={() => updateDispute(d.id, 'UNDER_REVIEW')}
                        >
                          {t('markUnderReview')}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === d.id}
                        onClick={() => updateDispute(d.id, 'RESOLVED')}
                      >
                        {t('resolveButton')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={busyId === d.id}
                        onClick={() => updateDispute(d.id, 'DISMISSED')}
                      >
                        {t('dismissButton')}
                      </Button>
                    </div>
                  ) : d.resolutionNote ? (
                    <p className="text-xs text-muted-foreground">{d.resolutionNote}</p>
                  ) : null}
                </div>
              ))}
            </div>
          )
        ) : reviews.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">{t('emptyReviews')}</p>
        ) : (
          <div className="space-y-3">
            {reviews.map((r) => (
              <div
                key={r.id}
                className="rounded-lg border border-border p-4 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <p className="font-semibold text-primary">
                    {r.customerName} → {r.driverName} · {r.rating}/5 ★
                  </p>
                  <p className="font-mono text-xs text-muted-foreground">{r.bookingRef}</p>
                  {r.comment ? <p className="text-sm text-foreground">{r.comment}</p> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={r.moderationStatus === 'PUBLISHED' ? 'success' : 'destructive'}>
                    {t(`mod${r.moderationStatus}`)}
                  </Badge>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === r.id}
                    onClick={() => moderateReview(r.id, 'PUBLISHED')}
                  >
                    {t('publishReview')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === r.id}
                    onClick={() => moderateReview(r.id, 'FLAGGED')}
                  >
                    {t('flagReview')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={busyId === r.id}
                    onClick={() => moderateReview(r.id, 'HIDDEN')}
                  >
                    {t('hideReview')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

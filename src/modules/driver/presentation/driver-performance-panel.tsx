'use client';

import { useTranslations } from 'next-intl';
import type { DriverPerformanceSummaryDto } from '@/modules/driver/infrastructure/driver-performance-repository';
import { formatShortName } from '@/modules/driver/domain/period-ranges';
import { cn } from '@/shared/utils/cn';

interface DriverPerformancePanelProps {
  summary: DriverPerformanceSummaryDto;
}

const BAR_COLOR: Record<1 | 2 | 3 | 4 | 5, string> = {
  5: 'bg-success',
  4: 'bg-primary',
  3: 'bg-accent',
  2: 'bg-muted-foreground',
  1: 'bg-destructive',
};

/**
 * Stitch "Performance & Ratings" body. Only real, stored metrics are shown: average rating and
 * published reviews, completed trips, accepted/declined/cancelled booking counts and the star
 * breakdown. The design's tier/"Top 5%", on-time rate and praise tags are not shown because none
 * of them is measured. Customer names are abbreviated (e.g. "Meera K.").
 */
export function DriverPerformancePanel({ summary }: DriverPerformancePanelProps) {
  const t = useTranslations('driverPerformance');
  const tDash = useTranslations('driverDash');
  const maxBar = Math.max(1, ...Object.values(summary.ratingBreakdown));

  const stat = (label: string, value: number) => (
    <div className="min-w-0">
      <p className="text-primary-foreground/80">{label}</p>
      <p className="font-semibold tabular-nums">{value}</p>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl bg-primary text-primary-foreground p-6 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 text-xs text-primary-foreground/80">
          <span>
            {summary.publishedReviewCount > 0
              ? `${t('publishedReviewsLabel')}: ${summary.publishedReviewCount}`
              : t('noRatingsYet')}
          </span>
          <span className="tabular-nums">
            {tDash('tripsCount', { count: summary.completedTrips })}
          </span>
        </div>
        <div className="flex items-baseline gap-2 flex-wrap">
          <h1 className="font-heading text-4xl font-bold text-accent tabular-nums">
            {summary.averageRating !== null ? `${summary.averageRating.toFixed(2)} ★` : '—'}
          </h1>
          <span className="text-sm text-primary-foreground/80">{tDash('customerRating')}</span>
        </div>
        <div className="grid grid-cols-3 gap-2 border-t border-primary-foreground/20 pt-3 text-xs">
          {stat(tDash('acceptedShort'), summary.acceptedBookings)}
          {stat(tDash('declinedShort'), summary.rejectedBookings)}
          {stat(tDash('cancelledShort'), summary.cancelledBookings)}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3">
        <h2 className="font-heading text-base font-bold text-primary">{t('breakdownTitle')}</h2>
        <div className="flex flex-col gap-2">
          {([5, 4, 3, 2, 1] as const).map((star) => {
            const count = summary.ratingBreakdown[star];
            return (
              <div key={star} className="flex items-center gap-2 text-xs">
                <span className="w-8 font-semibold text-primary tabular-nums">{star} ★</span>
                <div
                  className="h-2 flex-1 overflow-hidden rounded-full bg-background"
                  role="img"
                  aria-label={`${star} ★: ${count}`}
                >
                  <div
                    className={cn('h-full rounded-full', BAR_COLOR[star])}
                    style={{ width: `${Math.round((count / maxBar) * 100)}%` }}
                  />
                </div>
                <span className="w-8 text-end text-muted-foreground tabular-nums">{count}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3">
        <h2 className="font-heading text-base font-bold text-primary">{t('recentReviewsTitle')}</h2>
        {summary.recentReviews.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('emptyReviews')}</p>
        ) : (
          summary.recentReviews.map((r) => (
            <article
              key={r.id}
              className="rounded-lg border border-border bg-background p-3 flex flex-col gap-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-primary break-words">
                  {formatShortName(r.customerName)}
                </span>
                <span className="shrink-0 rounded-full bg-accent/25 px-2 py-0.5 text-xs font-medium text-primary tabular-nums">
                  {r.rating.toFixed(1)} ★
                </span>
              </div>
              {r.comment ? (
                <p className="text-sm text-muted-foreground break-words">“{r.comment}”</p>
              ) : null}
              <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {r.bookingRef}
              </p>
            </article>
          ))
        )}
      </section>
    </div>
  );
}

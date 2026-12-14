import { CheckCircle2, Circle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { TripStatus } from '@/generated/prisma/client';
import { cn } from '@/shared/utils/cn';

const STEPS: TripStatus[] = [
  'ACCEPTED_PENDING_START',
  'DRIVER_EN_ROUTE',
  'DRIVER_ARRIVED',
  'TRIP_IN_PROGRESS',
  'TRIP_COMPLETED',
];

export function TripTimeline({ currentStatus }: { currentStatus: TripStatus }) {
  const t = useTranslations('trip');
  const currentIndex = STEPS.indexOf(currentStatus);

  function labelFor(status: TripStatus): string {
    switch (status) {
      case 'ACCEPTED_PENDING_START':
        return t('statusPendingStart');
      case 'DRIVER_EN_ROUTE':
        return t('statusEnRoute');
      case 'DRIVER_ARRIVED':
        return t('statusArrived');
      case 'TRIP_IN_PROGRESS':
        return t('statusInProgress');
      case 'TRIP_COMPLETED':
        return t('statusCompleted');
    }
  }

  return (
    <ol className="grid grid-cols-1 gap-3 sm:grid-cols-5" aria-label={t('timelineTitle')}>
      {STEPS.map((step, idx) => {
        const done = idx < currentIndex || currentStatus === 'TRIP_COMPLETED';
        const active = idx === currentIndex && currentStatus !== 'TRIP_COMPLETED';
        return (
          <li
            key={step}
            className={cn(
              'flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors',
              done
                ? 'border-success/40 bg-success-container/60 text-[#003822]'
                : active
                  ? 'border-accent bg-accent-container text-primary'
                  : 'border-border bg-surface-white text-muted-foreground'
            )}
          >
            {done ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            ) : (
              <Circle
                className={cn('h-4 w-4 shrink-0', active ? 'text-primary' : 'text-muted-grey')}
                aria-hidden="true"
              />
            )}
            <span>{labelFor(step)}</span>
          </li>
        );
      })}
    </ol>
  );
}

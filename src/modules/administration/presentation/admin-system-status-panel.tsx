import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import type { ProviderState, SystemStatus } from '@/shared/ops/system-status';

const STATE_VARIANT: Record<ProviderState, 'success' | 'gold' | 'destructive' | 'outline'> = {
  LIVE: 'success',
  TEST: 'gold',
  UNCONFIGURED: 'outline',
  INVALID: 'destructive',
};

export function AdminSystemStatusPanel({ status }: { status: SystemStatus }) {
  const t = useTranslations('systemStatus');
  const checkVariant = { PASS: 'success', WARN: 'gold', FAIL: 'destructive' } as const;

  return (
    <div className="space-y-6" data-testid="system-status-panel">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium">{t('environment')}</span>
        <Badge variant={status.environment === 'production' ? 'success' : 'gold'}>
          {status.environment === 'production' ? t('envProduction') : t('envDemo')}
        </Badge>
        <span className="text-sm text-muted-foreground">
          {t('summary', {
            pass: status.summary.PASS,
            warn: status.summary.WARN,
            fail: status.summary.FAIL,
          })}
        </span>
      </div>

      <section aria-labelledby="providers-heading" className="space-y-3">
        <h2 id="providers-heading" className="font-heading text-lg font-semibold text-primary">
          {t('providersHeading')}
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {status.providers.map((p) => (
            <li
              key={p.id}
              data-testid={`provider-${p.id}`}
              className="min-w-0 rounded-xl border border-border bg-surface-white p-4"
            >
              <p className="text-xs font-medium text-muted-foreground">{t(`provider_${p.id}`)}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge variant={STATE_VARIANT[p.state]}>{t(`state_${p.state}`)}</Badge>
                {p.id !== 'cron' && p.id !== 'push' ? (
                  <span className="break-all text-xs text-muted-foreground">{p.detail}</span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="checks-heading" className="space-y-3">
        <h2 id="checks-heading" className="font-heading text-lg font-semibold text-primary">
          {t('checksHeading')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('checksHint')}</p>
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface-white">
          {status.checks.map((c) => (
            <li
              key={c.id}
              data-testid={`check-${c.id}`}
              className="flex items-center justify-between gap-3 px-4 py-3"
            >
              <span className="min-w-0 text-sm">{t(`check_${c.id}`)}</span>
              <Badge variant={checkVariant[c.status]}>{t(`status_${c.status}`)}</Badge>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

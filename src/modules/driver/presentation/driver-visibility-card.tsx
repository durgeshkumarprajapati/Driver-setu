import { CheckCircle2, Circle, Eye, EyeOff, TriangleAlert } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { DriverVisibilityDto } from '@/modules/driver/infrastructure/driver-profile-repository';
import { cn } from '@/shared/utils/cn';

/**
 * Tells a driver whether customers can find and book them, and which condition is missing.
 * Mirrors the discovery rule (active account, not suspended, KYC-approved and published).
 */
export async function DriverVisibilityCard({ visibility }: { visibility: DriverVisibilityDto }) {
  const t = await getTranslations('driverVis');
  const tExp = await getTranslations('docExpiry');
  const tKyc = await getTranslations('kyc');
  const locale = await getLocale();
  const { checks } = visibility;
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(
      new Date(iso)
    );

  const alerts =
    visibility.expiryAlerts.length > 0 ? (
      <ul data-testid="driver-expiry-alerts" className="flex flex-col gap-1.5">
        {visibility.expiryAlerts.map((a) => (
          <li
            key={a.documentType}
            data-state={a.state}
            className={cn(
              'flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-3 py-2 text-xs',
              a.state === 'EXPIRED'
                ? 'border-destructive/40 bg-destructive/5 text-destructive'
                : 'border-accent bg-accent/10 text-foreground'
            )}
          >
            <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {a.state === 'EXPIRED'
                ? tExp('cardExpired', {
                    document: tKyc(`type${a.documentType}`),
                    date: formatDate(a.expiresAt),
                  })
                : tExp('cardExpiring', {
                    document: tKyc(`type${a.documentType}`),
                    date: formatDate(a.expiresAt),
                  })}
            </span>
            <Link href="/driver/kyc" className="font-semibold text-primary hover:underline">
              {tExp('cardAction')}
            </Link>
          </li>
        ))}
      </ul>
    ) : null;

  const docHint = (state: DriverVisibilityDto['documents']['licence']) =>
    state === 'NONE'
      ? t('docNone')
      : state === 'PENDING'
        ? t('docPending')
        : state === 'REJECTED'
          ? t('docRejected')
          : state === 'EXPIRED'
            ? tExp('hintExpired')
            : null;

  const items: Array<{ ok: boolean; label: string; hint?: string | null }> = [
    { ok: checks.accountActive, label: t('accountActive') },
    { ok: checks.notSuspended, label: t('notSuspended') },
    {
      ok: checks.licenceApproved,
      label: t('licenceApproved'),
      hint: docHint(visibility.documents.licence),
    },
    {
      ok: checks.identityApproved,
      label: t('identityApproved'),
      hint: docHint(visibility.documents.identity),
    },
    { ok: checks.onboardingApproved, label: t('onboardingApproved') },
    { ok: checks.published, label: t('published') },
  ];

  if (visibility.visible) {
    return (
      <section
        data-testid="driver-visibility"
        data-visible="true"
        className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-1"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-success">
          <Eye className="h-4 w-4" aria-hidden="true" />
          <span>{t('visibleTitle')}</span>
        </div>
        {alerts}
        {!visibility.hasUpcomingAvailability ? (
          <p className="text-xs text-muted-foreground">{t('needAvailability')}</p>
        ) : null}
        {!visibility.profileComplete ? (
          <p className="text-xs text-muted-foreground">
            <Link href="/driver/register" className="font-semibold text-primary hover:underline">
              {t('completeProfile')}
            </Link>
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section
      data-testid="driver-visibility"
      data-visible="false"
      className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3"
    >
      <div className="flex items-center gap-2">
        <EyeOff className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <h2 className="font-heading text-base font-bold text-primary">{t('hiddenTitle')}</h2>
      </div>
      <p className="text-sm text-muted-foreground">{t('hiddenDesc')}</p>
      {alerts}
      <ul className="flex flex-col gap-1.5">
        {items.map((i) => (
          <li key={i.label} className="flex items-center gap-2 text-sm">
            {i.ok ? (
              <CheckCircle2 className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
            ) : (
              <Circle className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
            )}
            <span className={cn(i.ok ? 'text-foreground' : 'text-muted-foreground')}>
              {i.label}
              {!i.ok && i.hint ? <span className="text-xs"> · {i.hint}</span> : null}
              <span className="sr-only"> — {i.ok ? t('done') : t('pending')}</span>
            </span>
          </li>
        ))}
      </ul>
      {visibility.publishPending ? (
        <p
          role="note"
          className="rounded-lg border border-accent bg-accent/10 px-3 py-2 text-xs text-foreground"
        >
          {t('publishPending')}
        </p>
      ) : null}
    </section>
  );
}

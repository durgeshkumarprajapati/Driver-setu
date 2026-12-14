import { useTranslations } from 'next-intl';

/**
 * Instant feedback while a portal page loads on the server. Shown by the route-level loading.tsx
 * files, so a tap on a tab or a back link responds immediately instead of looking frozen while the
 * next page's data is fetched.
 */
export function PageLoading() {
  const t = useTranslations('common');
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="page-loading"
      className="min-h-screen bg-background flex flex-col"
    >
      <div className="h-16 bg-primary shrink-0" />
      <div className="h-1 w-full overflow-hidden bg-accent/20" aria-hidden="true">
        <div className="page-loading__bar h-full w-1/3 bg-accent" />
      </div>
      <div className="flex-1 mx-auto w-full max-w-2xl p-4 flex flex-col gap-4" aria-hidden="true">
        <div className="h-24 rounded-xl bg-muted animate-pulse" />
        <div className="h-40 rounded-xl bg-muted animate-pulse" />
        <div className="h-24 rounded-xl bg-muted animate-pulse" />
      </div>
      <span className="sr-only">{t('loading')}</span>
    </div>
  );
}

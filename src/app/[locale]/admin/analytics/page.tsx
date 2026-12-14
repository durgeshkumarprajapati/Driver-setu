import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { ErrorState } from '@/components/common/error-state';
import { SiteHeader } from '@/components/layouts/site-header';
import {
  analyticsQuerySchema,
  getAnalyticsReport,
} from '@/modules/administration/application/analytics-service';
import { AdminAnalyticsPanel } from '@/modules/administration/presentation/admin-analytics-panel';
import { AdminShell } from '@/modules/administration/presentation/admin-shell';
import { getCurrentSession } from '@/modules/identity';
import { hasPermission } from '@/shared/auth';
import { AppError } from '@/shared/errors';

export const dynamic = 'force-dynamic';

function last(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[v.length - 1] : v;
}

export default async function AdminAnalyticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/admin/login', locale });
  }

  const [t, tPortal] = await Promise.all([
    getTranslations('adminAnalytics'),
    getTranslations('portal'),
  ]);

  if (!session!.roles.includes('ADMIN') || !hasPermission(session!.roles, 'analytics:read')) {
    return (
      <div className="min-h-screen flex flex-col">
        <SiteHeader />
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12">
          <ErrorState
            title={tPortal('unauthorizedTitle')}
            description={tPortal('unauthorizedDesc')}
          />
        </main>
      </div>
    );
  }

  const sp = await searchParams;
  const raw = {
    preset: last(sp.preset),
    from: last(sp.from),
    to: last(sp.to),
    includeDemo: last(sp.includeDemo),
  };
  const parsed = analyticsQuerySchema.safeParse(
    Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined && v !== ''))
  );

  let error: string | null = null;
  let query = parsed.success ? parsed.data : {};
  if (!parsed.success) error = t('invalidRange');
  let report;
  try {
    report = await getAnalyticsReport(query);
  } catch (err) {
    if (!(err instanceof AppError) || err.code !== 'VALIDATION_ERROR') throw err;
    error = err.message;
    query = {};
    report = await getAnalyticsReport(query);
  }

  const qs = new URLSearchParams({
    preset: report.range.preset,
    from: report.range.from,
    to: report.range.to,
    includeDemo: report.includeDemo ? '1' : '0',
  });

  return (
    <AdminShell active="analytics" fullName={session!.fullName} userId={session!.userId}>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <div>
          <h1 className="font-heading text-2xl font-bold text-primary">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <AdminAnalyticsPanel
          report={report}
          error={error}
          exportHref={`/api/admin/analytics/export?${qs.toString()}`}
        />
      </main>
    </AdminShell>
  );
}

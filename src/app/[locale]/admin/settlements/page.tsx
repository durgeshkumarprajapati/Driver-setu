import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { ErrorState } from '@/components/common/error-state';
import { SiteHeader } from '@/components/layouts/site-header';
import {
  getReconciliationForQuery,
  listDriverPayouts,
  listSettlementDrivers,
  reconciliationQuerySchema,
} from '@/modules/administration/application/settlement-service';
import { AdminSettlementsPanel } from '@/modules/administration/presentation/admin-settlements-panel';
import { AdminShell } from '@/modules/administration/presentation/admin-shell';
import { getCurrentSession } from '@/modules/identity';
import { hasPermission } from '@/shared/auth';
import { AppError } from '@/shared/errors';

export const dynamic = 'force-dynamic';

function last(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[v.length - 1] : v;
}

export default async function AdminSettlementsPage({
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
    getTranslations('adminSettlements'),
    getTranslations('portal'),
  ]);

  if (!session!.roles.includes('ADMIN') || !hasPermission(session!.roles, 'settlement:manage')) {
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
  const parsed = reconciliationQuerySchema.safeParse(
    Object.fromEntries(
      Object.entries({ preset: last(sp.preset), from: last(sp.from), to: last(sp.to) }).filter(
        ([, v]) => v !== undefined && v !== ''
      )
    )
  );
  let query = parsed.success ? parsed.data : {};
  let error: string | null = parsed.success ? null : t('invalidRange');

  const [drivers, payouts] = await Promise.all([
    listSettlementDrivers(),
    listDriverPayouts({ take: 100 }),
  ]);
  let reconciliation;
  try {
    reconciliation = await getReconciliationForQuery(query);
  } catch (err) {
    if (!(err instanceof AppError) || err.code !== 'VALIDATION_ERROR') throw err;
    error = err.message;
    query = {};
    reconciliation = await getReconciliationForQuery(query);
  }

  return (
    <AdminShell active="settlements" fullName={session!.fullName} userId={session!.userId}>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <div>
          <h1 className="font-heading text-2xl font-bold text-primary">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        {error ? (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}
        <AdminSettlementsPanel
          initialDrivers={drivers}
          initialPayouts={payouts}
          reconciliation={reconciliation}
          reconciliationQuery={{
            preset: query.preset ?? '30d',
            from: reconciliation.range.from,
            to: reconciliation.range.to,
          }}
        />
      </main>
    </AdminShell>
  );
}

import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { listDriverPayoutHistory } from '@/modules/driver';
import { parseStatementRange } from '@/modules/driver/domain/statement';
import { getDriverStatementRepo } from '@/modules/driver/infrastructure/driver-statement-repository';
import { DriverStatementPanel } from '@/modules/driver/presentation/driver-statement-panel';
import { AppError } from '@/shared/errors';
import { DriverPayoutsPanel } from '@/modules/driver/presentation/driver-payouts-panel';
import { DriverBackHeader, PartnerChip } from '@/modules/driver/presentation/driver-page-chrome';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

function last(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[v.length - 1] : v;
}

export default async function DriverPayoutsPage({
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
    redirect({ href: '/driver/login', locale });
  }

  const [tPortal, tDash] = await Promise.all([
    getTranslations('portal'),
    getTranslations('driverDash'),
  ]);

  if (!session!.roles.includes('DRIVER')) {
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

  const history = await listDriverPayoutHistory(session!.userId);

  const sp = await searchParams;
  const period = last(sp.period);
  const from = last(sp.from);
  const to = last(sp.to);
  let statementError: string | null = null;
  let range;
  try {
    range = parseStatementRange({ preset: period, from, to });
  } catch (err) {
    if (!(err instanceof AppError) || err.code !== 'VALIDATION_ERROR') throw err;
    statementError = err.message;
    range = parseStatementRange({});
  }
  const statement = await getDriverStatementRepo(session!.userId, range);

  return (
    <DriverShell
      active="payouts"
      header={
        <DriverBackHeader
          title={tDash('pagePayouts')}
          trailing={<PartnerChip profileId={history.driverProfileId} />}
        />
      }
    >
      <div>
        <h1 className="font-heading text-2xl font-bold text-primary text-balance">
          {tDash('payoutTaxTitle')}
        </h1>
        <p className="text-sm text-muted-foreground text-pretty">{tDash('payoutTaxSubtitle')}</p>
      </div>

      <DriverStatementPanel statement={statement} error={statementError} />

      <DriverPayoutsPanel history={history} />
    </DriverShell>
  );
}

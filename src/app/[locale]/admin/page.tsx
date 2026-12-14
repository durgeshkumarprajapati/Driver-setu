import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import {
  getAdminDashboardOverview,
  getAdminOperationsReconciliation,
} from '@/modules/administration';
import { AdminShell } from '@/modules/administration/presentation/admin-shell';
import { formatInrFromPaise } from '@/shared/utils/format';
import { prisma } from '@/shared/database/prisma';
import { SiteHeader } from '@/components/layouts/site-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function AdminPortalPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/admin/login', locale });
  }

  const tPortal = await getTranslations('portal');
  const tRecon = await getTranslations('reconciliation');
  const tDash = await getTranslations('adminDashboard');
  const tStatus = await getTranslations('systemStatus');

  if (!session!.roles.includes('ADMIN')) {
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

  const adminProfile = await prisma.adminProfile.findUnique({
    where: { userId: session!.userId },
    select: { isSuperAdmin: true },
  });
  const canViewReconciliation = Boolean(adminProfile?.isSuperAdmin);

  const [overview, recentAuditLogs, recon] = await Promise.all([
    getAdminDashboardOverview(),
    prisma.authAuditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, eventType: true, outcome: true },
    }),
    canViewReconciliation ? getAdminOperationsReconciliation() : Promise.resolve(null),
  ]);

  const inr = (paise: number) => formatInrFromPaise(paise);
  const { revenue, statusSplit } = overview;
  const vsLast =
    revenue.previousMonthPaise > 0
      ? ((revenue.monthToDatePaise - revenue.previousMonthPaise) / revenue.previousMonthPaise) * 100
      : null;
  const pct = (n: number) => (statusSplit.total === 0 ? 0 : (n / statusSplit.total) * 100);
  const trendMax = Math.max(...overview.trend.map((d) => d.paise), 0);
  const peak = overview.trend.reduce((a, b) => (b.paise > a.paise ? b : a), overview.trend[0]!);
  const dayLabel = (iso: string) =>
    new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(
      new Date(`${iso}T00:00:00Z`)
    );

  const statusLabel: Record<string, string> = {
    REQUESTED: tDash('statusRequested'),
    ACCEPTED: tDash('statusAccepted'),
    REJECTED: tDash('statusRejected'),
    CANCELLED: tDash('statusCancelled'),
    DRIVER_EN_ROUTE: tDash('statusEnRoute'),
    DRIVER_ARRIVED: tDash('statusArrived'),
    TRIP_IN_PROGRESS: tDash('statusInProgress'),
    TRIP_COMPLETED: tDash('statusCompleted'),
  };
  const statusClass = (st: string) =>
    st === 'TRIP_COMPLETED'
      ? 'bg-success/15 text-success'
      : st === 'REJECTED' || st === 'CANCELLED'
        ? 'bg-destructive/10 text-destructive'
        : 'bg-accent/25 text-primary';

  const kpi = 'bg-surface-white rounded-xl border border-border p-4 flex flex-col gap-1 min-w-0';
  const kpiLabel = 'text-xs text-muted-foreground';
  const kpiValue = 'font-heading text-xl font-bold text-primary tabular-nums break-words';

  return (
    <AdminShell
      active="dashboard"
      title={tDash('title')}
      titleAsHeading
      fullName={session!.fullName}
      userId={session!.userId}
    >
      <main className="p-4 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
        <section
          aria-label={tDash('kpiAria')}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <article className={kpi}>
            <span className={kpiLabel}>{tDash('kpiRevenueMtd')}</span>
            <span className={kpiValue}>{inr(revenue.monthToDatePaise)}</span>
            <span className="text-xs text-muted-foreground">
              {vsLast === null
                ? tDash('kpiNoPriorMonth')
                : tDash('kpiVsLastMonth', {
                    pct: `${vsLast >= 0 ? '+' : ''}${vsLast.toFixed(1)}%`,
                  })}
              {revenue.includesDemoData ? ` · ${tDash('kpiDemoNote')}` : ''}
            </span>
          </article>
          <article className={kpi}>
            <span className={kpiLabel}>{tDash('kpiOpenDisputes')}</span>
            <span className={kpiValue}>{overview.openDisputeCount}</span>
            <Link
              href="/admin/disputes"
              className="text-xs font-medium text-primary hover:underline"
            >
              {tDash('kpiOpenDisputesNote')}
            </Link>
          </article>
          <article className={kpi}>
            <span className={kpiLabel}>{tDash('kpiVerified')}</span>
            <span className={kpiValue}>
              {overview.verifiedDriverCount.toLocaleString(locale)} /{' '}
              {overview.customerCount.toLocaleString(locale)}
            </span>
            <span className="text-xs self-start rounded-full bg-accent/25 px-2 py-0.5 text-primary tabular-nums">
              {tDash('kpiPendingKyc', { count: overview.pendingKycCount })}
            </span>
          </article>
          <article className={kpi}>
            <span className={kpiLabel}>{tDash('kpiTrips')}</span>
            <span className={kpiValue}>
              {overview.activeTripCount.toLocaleString(locale)} /{' '}
              {overview.completedTripCount.toLocaleString(locale)}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {tDash('kpiCancelled', { pct: `${overview.cancelledOrRejectedPct.toFixed(1)}%` })}
            </span>
          </article>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-8 bg-surface-white rounded-xl border border-border p-6 flex flex-col gap-4 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-heading text-lg font-bold text-primary">
                  {tDash('trendTitle')}
                </h2>
                <p className="text-sm text-muted-foreground">{tDash('trendSubtitle')}</p>
              </div>
              {trendMax > 0 ? (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {tDash('trendPeak', { amount: inr(peak.paise), day: dayLabel(peak.date) })}
                </span>
              ) : null}
            </div>
            <svg
              className="w-full h-52"
              viewBox="0 0 640 180"
              fill="none"
              role="img"
              aria-label={tDash('trendTitle')}
            >
              <line
                x1="0"
                y1="150"
                x2="640"
                y2="150"
                stroke="currentColor"
                className="text-border"
                strokeWidth="1"
              />
              {overview.trend.map((d, i) => {
                const h = trendMax === 0 ? 0 : Math.max(2, (d.paise / trendMax) * 132);
                const isPeak = trendMax > 0 && d.date === peak.date;
                const x = 28 + i * 88;
                return (
                  <g key={d.date}>
                    <rect
                      x={x}
                      y={150 - h}
                      width="52"
                      height={h}
                      rx="4"
                      className={isPeak ? 'fill-accent' : 'fill-primary'}
                    />
                    <text
                      x={x + 26}
                      y="170"
                      textAnchor="middle"
                      fontSize="12"
                      className="fill-muted-foreground"
                    >
                      {dayLabel(d.date)}
                    </text>
                  </g>
                );
              })}
            </svg>
            {trendMax === 0 ? (
              <p className="text-sm text-muted-foreground">{tDash('trendEmpty')}</p>
            ) : null}
          </section>

          <section className="lg:col-span-4 bg-surface-white rounded-xl border border-border p-6 flex flex-col gap-4 min-w-0">
            <h2 className="font-heading text-lg font-bold text-primary">{tDash('splitTitle')}</h2>
            {(
              [
                ['splitCompleted', statusSplit.completed, 'bg-success'],
                ['splitInProgress', statusSplit.inProgress, 'bg-accent'],
                ['splitRequested', statusSplit.requested, 'bg-primary'],
                ['splitCancelled', statusSplit.cancelledOrRejected, 'bg-destructive'],
              ] as const
            ).map(([key, n, color]) => (
              <div key={key} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span>{tDash(key)}</span>
                  <span className="font-semibold text-primary tabular-nums">
                    {pct(n).toFixed(1)}%
                  </span>
                </div>
                <div className="w-full h-2 bg-background rounded-full overflow-hidden">
                  <div
                    className={`h-full ${color}`}
                    style={{ width: `${Math.min(100, pct(n))}%` }}
                  />
                </div>
              </div>
            ))}
          </section>
        </div>

        <section className="bg-surface-white rounded-xl border border-border overflow-hidden">
          <div className="p-6 border-b border-border">
            <h2 className="font-heading text-lg font-bold text-primary">{tDash('recentTitle')}</h2>
          </div>
          {overview.recentBookings.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{tDash('emptyBookings')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse text-sm">
                <thead>
                  <tr className="bg-background border-b border-border text-xs text-muted-foreground">
                    {(
                      [
                        'colBookingId',
                        'colCustomer',
                        'colDriver',
                        'colCity',
                        'colFare',
                        'colStatus',
                      ] as const
                    ).map((c) => (
                      <th key={c} scope="col" className="py-3 px-4 text-start font-medium">
                        {tDash(c)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {overview.recentBookings.map((b) => (
                    <tr key={b.id}>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                        {b.bookingRef}
                      </td>
                      <td className="py-3 px-4">{b.customerName}</td>
                      <td className="py-3 px-4">{b.driverName}</td>
                      <td className="py-3 px-4">{b.city}</td>
                      <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                        {b.farePaise === null ? '—' : inr(b.farePaise)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${statusClass(b.status)}`}
                        >
                          {statusLabel[b.status]}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {recon ? (
          <Card>
            <CardHeader>
              <CardTitle>{tRecon('title')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">{tRecon('capturedPayments')}</p>
                <p className="font-mono text-lg font-bold text-primary tabular-nums">
                  {recon.capturedPaymentCount} (₹{(recon.capturedTotalPaise / 100).toFixed(2)})
                </p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Refunded: ₹{(recon.refundedTotalPaise / 100).toFixed(2)}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">{tRecon('pendingSettlements')}</p>
                <p className="font-mono text-lg font-bold text-primary tabular-nums">
                  {recon.pendingSettlementCount} (₹{(recon.pendingSettlementPaise / 100).toFixed(2)}
                  )
                </p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Demo-derived: ₹{(recon.demoDerivedNetPaise / 100).toFixed(2)} · Commercial: ₹
                  {(recon.commercialPayableNetPaise / 100).toFixed(2)}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">{tRecon('openDisputes')}</p>
                <p className="font-mono text-lg font-bold text-primary tabular-nums">
                  {recon.openDisputeCount}
                </p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Settled payouts: {recon.settledPayoutCount} · Failed: {recon.failedPayoutCount}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">{tRecon('failedNotifications')}</p>
                <p className="font-mono text-lg font-bold text-primary tabular-nums">
                  {recon.failedNotificationCount}
                </p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Adjustments: {recon.refundAdjustmentCount} (₹
                  {(recon.refundAdjustmentNetPaise / 100).toFixed(2)})
                </p>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Auth Audit Trail (Recent 10)</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border text-sm">
              {recentAuditLogs.map((log) => (
                <li key={log.id} className="flex items-center justify-between py-2 gap-4">
                  <span className="font-mono text-xs">{log.eventType}</span>
                  <Badge variant={log.outcome === 'SUCCESS' ? 'success' : 'destructive'}>
                    {log.outcome}
                  </Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Link
          href="/admin/system-status"
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {tStatus('navLink')}
        </Link>
      </main>
    </AdminShell>
  );
}

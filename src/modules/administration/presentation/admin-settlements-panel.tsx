'use client';

/* eslint-disable @next/next/no-html-link-for-pages -- CSV downloads are API routes, not pages */

import { useCallback, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Discrepancy } from '@/modules/administration/domain/settlement';
import type {
  PayoutDto,
  ReconciliationReportDto,
  SettlementDriverRowDto,
} from '@/modules/administration/infrastructure/settlement-repository';
import { BulkPayoutsSection } from '@/modules/payout-workflow/presentation/bulk-payouts-section';
import { RevealBankDetails } from '@/modules/payout-workflow/presentation/reveal-bank-details';
import { formatInrFromPaise } from '@/shared/utils/format';

interface Props {
  initialDrivers: SettlementDriverRowDto[];
  initialPayouts: PayoutDto[];
  reconciliation: ReconciliationReportDto;
  reconciliationQuery: { preset: string; from: string; to: string };
}

type ApiError = { error?: { message?: string } };

const FIELD =
  'flex h-10 w-full rounded-lg border border-input bg-surface-white px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function AdminSettlementsPanel({
  initialDrivers,
  initialPayouts,
  reconciliation,
  reconciliationQuery,
}: Props) {
  const t = useTranslations('adminSettlements');
  const tw = useTranslations('payoutWorkflow');
  const locale = useLocale();
  const [statusFilter, setStatusFilter] = useState<'' | PayoutDto['status']>('');
  const [drivers, setDrivers] = useState(initialDrivers);
  const [payouts, setPayouts] = useState(initialPayouts);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [action, setAction] = useState<{ payoutId: string; kind: 'paid' | 'failed' } | null>(null);
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  // One idempotency key per driver while a create is unresolved: a double click or a retry after a
  // network error replays the same request instead of creating a second payout.
  const keys = useRef(new Map<string, string>());

  const fmtDate = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleDateString(locale, {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : '—';

  const refresh = useCallback(async (status: '' | PayoutDto['status'] = '') => {
    const res = await fetch(`/api/admin/settlements${status ? `?status=${status}` : ''}`, {
      cache: 'no-store',
    });
    if (!res.ok) return;
    const json = (await res.json()) as {
      drivers: SettlementDriverRowDto[];
      payouts: PayoutDto[];
    };
    setDrivers(json.drivers);
    setPayouts(json.payouts);
  }, []);

  async function call(
    url: string,
    body: unknown,
    busyKey: string
  ): Promise<'ok' | 'rejected' | 'network'> {
    setBusy(busyKey);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as ApiError | null;
        setMessage({ kind: 'error', text: json?.error?.message ?? t('genericError') });
        return 'rejected';
      }
      await refresh(statusFilter);
      return 'ok';
    } catch {
      setMessage({ kind: 'error', text: t('genericError') });
      return 'network';
    } finally {
      setBusy(null);
    }
  }

  async function createPayout(driverProfileId: string) {
    const key = keys.current.get(driverProfileId) ?? `po-${crypto.randomUUID()}`;
    keys.current.set(driverProfileId, key);
    const ok = await call(
      '/api/admin/settlements/payouts',
      { driverProfileId, idempotencyKey: key },
      `create:${driverProfileId}`
    );
    // Keep the key only after a network failure, where the outcome is unknown and a retry must replay.
    if (ok !== 'network') keys.current.delete(driverProfileId);
    if (ok === 'ok') setMessage({ kind: 'ok', text: t('payoutCreated') });
  }

  async function submitAction(e: React.FormEvent) {
    e.preventDefault();
    if (!action) return;
    const url = `/api/admin/settlements/payouts/${action.payoutId}/${action.kind}`;
    const body =
      action.kind === 'paid'
        ? { manualReference: reference, ...(notes.trim() ? { notes } : {}) }
        : { reason };
    const ok = await call(url, body, `${action.kind}:${action.payoutId}`);
    if (ok === 'ok') {
      setMessage({
        kind: 'ok',
        text: action.kind === 'paid' ? t('markedPaid') : t('markedFailed'),
      });
      setAction(null);
      setReference('');
      setNotes('');
      setReason('');
    }
  }

  const card = 'rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3 min-w-0';
  const th = 'px-2 py-2 text-start text-xs font-semibold text-muted-foreground whitespace-nowrap';
  const td = 'px-2 py-2 text-sm align-top';

  const statusVariant = (s: PayoutDto['status']) =>
    s === 'SETTLED' ? 'success' : s === 'FAILED' ? 'destructive' : 'gold';

  return (
    <div className="flex flex-col gap-6">
      {message ? (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={
            message.kind === 'error'
              ? 'rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive'
              : 'rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700'
          }
        >
          {message.text}
        </p>
      ) : null}

      <section className={card} aria-labelledby="st-drivers">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="st-drivers" className="font-heading text-lg font-bold text-primary">
            {t('driversHeading')}
          </h2>
          <Button asChild variant="outline" size="sm">
            <a href="/api/admin/settlements/export?type=settlements">{t('exportDrivers')}</a>
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t('cashNote')}</p>
        <p className="text-xs text-muted-foreground">{tw('recoveryNote')}</p>
        {drivers.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('noDrivers')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px]" data-testid="settlement-drivers">
              <caption className="sr-only">{t('driversHeading')}</caption>
              <thead>
                <tr>
                  <th scope="col" className={th}>
                    {t('colDriver')}
                  </th>
                  <th scope="col" className={th}>
                    {t('colPending')}
                  </th>
                  <th scope="col" className={th}>
                    {t('colEntries')}
                  </th>
                  <th scope="col" className={th}>
                    {t('colOldest')}
                  </th>
                  <th scope="col" className={th}>
                    {tw('colFees')}
                  </th>
                  <th scope="col" className={th}>
                    {t('colCashDue')}
                  </th>
                  <th scope="col" className={th}>
                    {tw('colDuesRecovered')}
                  </th>
                  <th scope="col" className={th}>
                    {tw('colFinalAmount')}
                  </th>
                  <th scope="col" className={th}>
                    {tw('colAccount')}
                  </th>
                  <th scope="col" className={th}>
                    {t('colOpenPayout')}
                  </th>
                  <th scope="col" className={th}>
                    <span className="sr-only">{t('colActions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {drivers.map((d) => (
                  <tr key={d.driverProfileId} className="border-t border-border">
                    <th scope="row" className={`${td} text-start font-normal`}>
                      <span className="font-medium">{d.name}</span>
                      {d.mobile ? (
                        <span className="block text-xs text-muted-foreground">{d.mobile}</span>
                      ) : null}
                    </th>
                    <td className={`${td} tabular-nums`}>
                      {formatInrFromPaise(d.pendingNetPaise)}
                    </td>
                    <td className={`${td} tabular-nums`}>{d.pendingEntryCount}</td>
                    <td className={td}>{fmtDate(d.oldestPendingAt)}</td>
                    <td className={`${td} tabular-nums`}>{formatInrFromPaise(d.feeNetPaise)}</td>
                    <td className={`${td} tabular-nums`}>
                      {formatInrFromPaise(d.cashCommissionDuePaise)}
                    </td>
                    <td className={`${td} tabular-nums`}>
                      {formatInrFromPaise(d.cashDuesRecoveredPreviewPaise)}
                    </td>
                    <td className={`${td} tabular-nums font-bold`}>
                      {formatInrFromPaise(d.payoutPreviewPaise)}
                    </td>
                    <td className={td}>
                      {d.hasPayoutAccount ? (
                        <span className="flex flex-col gap-1">
                          <Badge variant="success" className="self-start">
                            {tw('accountPresent')} ·{d.accountLast4}
                          </Badge>
                          <RevealBankDetails
                            driverProfileId={d.driverProfileId}
                            accountLast4={d.accountLast4}
                          />
                        </span>
                      ) : (
                        <Badge variant="destructive">{tw('accountAbsent')}</Badge>
                      )}
                    </td>
                    <td className={td}>
                      {d.openPayout ? (
                        <span className="font-mono text-xs">
                          {d.openPayout.payoutRef} · {t(`status_${d.openPayout.status}`)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={td}>
                      <Button
                        size="sm"
                        data-testid={`create-payout-${d.driverProfileId}`}
                        disabled={d.payoutPreviewPaise <= 0 || !d.hasPayoutAccount || busy !== null}
                        onClick={() => void createPayout(d.driverProfileId)}
                      >
                        {t('createPayout')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <BulkPayoutsSection onDone={() => refresh(statusFilter)} />

      <section className={card} aria-labelledby="st-payouts">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="st-payouts" className="font-heading text-lg font-bold text-primary">
            {t('payoutsHeading')}
          </h2>
          <Button asChild variant="outline" size="sm">
            <a href="/api/admin/settlements/export?type=payouts">{t('exportPayouts')}</a>
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="po-status" className="text-sm font-medium">
            {tw('filterStatus')}
          </label>
          <select
            id="po-status"
            value={statusFilter}
            onChange={(e) => {
              const next = e.target.value as '' | PayoutDto['status'];
              setStatusFilter(next);
              void refresh(next);
            }}
            className={`${FIELD} sm:w-56`}
          >
            <option value="">{tw('filterAll')}</option>
            {(['PENDING', 'PROCESSING', 'SETTLED', 'FAILED'] as const).map((st) => (
              <option key={st} value={st}>
                {t(`status_${st}`)}
              </option>
            ))}
          </select>
        </div>
        {payouts.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('noPayouts')}</p>
        ) : (
          <ul className="flex flex-col gap-3" data-testid="settlement-payouts">
            {payouts.map((p) => (
              <li
                key={p.id}
                className="rounded-lg border border-border bg-background p-3 flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-muted-foreground break-all">
                      {p.payoutRef}
                    </p>
                    <p className="text-sm font-medium">{p.driverName}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-heading text-base font-bold text-primary tabular-nums">
                      {formatInrFromPaise(p.amountPaise)}
                    </span>
                    <Badge variant={statusVariant(p.status)}>{t(`status_${p.status}`)}</Badge>
                    {p.isStuck ? <Badge variant="destructive">{t('stuck')}</Badge> : null}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('payoutMeta', { entries: p.entryCount, created: fmtDate(p.createdAt) })}
                  {p.settledAt ? ` · ${t('settledOn', { date: fmtDate(p.settledAt) })}` : ''}
                </p>
                {p.cashDuesRecoveredPaise > 0 || p.feeEntryCount > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {tw('payoutBreakdown', {
                      fees: formatInrFromPaise(p.feeNetPaise),
                      feeCount: p.feeEntryCount,
                      recovered: formatInrFromPaise(p.cashDuesRecoveredPaise),
                    })}
                  </p>
                ) : null}
                {p.status === 'PROCESSING' || p.status === 'PENDING' ? (
                  <RevealBankDetails
                    driverProfileId={p.driverProfileId}
                    accountLast4={
                      drivers.find((d) => d.driverProfileId === p.driverProfileId)?.accountLast4 ??
                      null
                    }
                  />
                ) : null}
                {p.manualReference ? (
                  <p className="text-xs">
                    {t('bankReference')}: <span className="font-mono">{p.manualReference}</span>
                  </p>
                ) : null}
                {p.failureReason ? (
                  <p className="text-xs text-destructive">
                    {t('failureReason')}: {p.failureReason}
                  </p>
                ) : null}
                {p.status === 'PROCESSING' || p.status === 'PENDING' ? (
                  action?.payoutId === p.id ? (
                    <form
                      onSubmit={submitAction}
                      className="flex flex-col gap-2"
                      aria-label={t(action.kind === 'paid' ? 'markPaid' : 'markFailed')}
                    >
                      {action.kind === 'paid' ? (
                        <>
                          <label htmlFor={`ref-${p.id}`} className="text-sm font-medium">
                            {t('referenceLabel')}
                          </label>
                          <Input
                            id={`ref-${p.id}`}
                            value={reference}
                            onChange={(e) => setReference(e.target.value)}
                            minLength={6}
                            maxLength={40}
                            required
                            autoComplete="off"
                          />
                          <label htmlFor={`notes-${p.id}`} className="text-sm font-medium">
                            {t('notesLabel')}
                          </label>
                          <textarea
                            id={`notes-${p.id}`}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            maxLength={500}
                            rows={2}
                            className={FIELD}
                          />
                        </>
                      ) : (
                        <>
                          <label htmlFor={`reason-${p.id}`} className="text-sm font-medium">
                            {t('reasonLabel')}
                          </label>
                          <Input
                            id={`reason-${p.id}`}
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            minLength={3}
                            maxLength={300}
                            required
                          />
                        </>
                      )}
                      <div className="flex gap-2">
                        <Button type="submit" size="sm" disabled={busy !== null}>
                          {t('confirm')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setAction(null)}
                        >
                          {t('cancel')}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        data-testid={`mark-paid-${p.id}`}
                        onClick={() => setAction({ payoutId: p.id, kind: 'paid' })}
                      >
                        {t('markPaid')}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setAction({ payoutId: p.id, kind: 'failed' })}
                      >
                        {t('markFailed')}
                      </Button>
                    </div>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ReconciliationSection report={reconciliation} query={reconciliationQuery} />
    </div>
  );
}

const NEW_ISSUES = new Set<string>([
  'FEE_WITHOUT_RETAINED_FEE',
  'RECOVERED_DUES_ON_FAILED_PAYOUT',
  'CASH_DUES_RECOVERED_TWICE',
]);

function discrepancyRefs(d: Discrepancy): string {
  return Object.entries(d.refs)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join(' · ');
}

function ReconciliationSection({
  report,
  query,
}: {
  report: ReconciliationReportDto;
  query: { preset: string; from: string; to: string };
}) {
  const t = useTranslations('adminSettlements');
  const tw = useTranslations('payoutWorkflow');
  const th = 'px-2 py-2 text-start text-xs font-semibold text-muted-foreground whitespace-nowrap';
  const td = 'px-2 py-2 text-sm align-top';
  const presets = ['7d', '30d', '90d', 'this_month', 'last_month', 'custom'] as const;
  const exportQs = new URLSearchParams({
    type: 'discrepancies',
    preset: query.preset,
    from: query.from,
    to: query.to,
  });
  return (
    <section
      className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3 min-w-0"
      aria-labelledby="st-recon"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="st-recon" className="font-heading text-lg font-bold text-primary">
          {t('reconHeading')}
        </h2>
        <Badge
          variant={report.status === 'balanced' ? 'success' : 'destructive'}
          data-testid="recon-status"
        >
          {report.status === 'balanced'
            ? t('reconBalanced')
            : t('reconIssues', { count: report.issueCount })}
        </Badge>
      </div>
      <form
        method="get"
        className="grid gap-3 sm:grid-cols-4 items-end"
        aria-label={t('reconFilters')}
      >
        <div className="space-y-1.5">
          <label htmlFor="rc-preset" className="text-sm font-medium">
            {t('rangeLabel')}
          </label>
          <select id="rc-preset" name="preset" defaultValue={query.preset} className={FIELD}>
            {presets.map((p) => (
              <option key={p} value={p}>
                {t(`preset_${p}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rc-from" className="text-sm font-medium">
            {t('fromLabel')}
          </label>
          <input id="rc-from" name="from" type="date" defaultValue={query.from} className={FIELD} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rc-to" className="text-sm font-medium">
            {t('toLabel')}
          </label>
          <input id="rc-to" name="to" type="date" defaultValue={query.to} className={FIELD} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm">
            {t('apply')}
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={`/api/admin/settlements/export?${exportQs.toString()}`}>
              {t('exportDiscrepancies')}
            </a>
          </Button>
        </div>
      </form>
      <dl className="grid gap-2 grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-3 text-sm">
        <div className="rounded-lg border border-border bg-background p-3">
          <dt className="text-xs text-muted-foreground">{t('totCaptured')}</dt>
          <dd className="font-bold tabular-nums">
            {formatInrFromPaise(report.totals.capturedPaymentsPaise)} (
            {report.totals.capturedPaymentsCount})
          </dd>
        </div>
        <div className="rounded-lg border border-border bg-background p-3">
          <dt className="text-xs text-muted-foreground">{t('totLedger')}</dt>
          <dd className="font-bold tabular-nums">
            {formatInrFromPaise(report.totals.ledgerGrossPaise)} ({report.totals.ledgerEarningCount}
            )
          </dd>
        </div>
        <div className="rounded-lg border border-border bg-background p-3">
          <dt className="text-xs text-muted-foreground">{t('totRefunded')}</dt>
          <dd className="font-bold tabular-nums">
            {formatInrFromPaise(report.totals.refundedPaise)}
          </dd>
        </div>
      </dl>
      {report.discrepancies.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">{t('reconNone')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]" data-testid="recon-table">
            <caption className="sr-only">{t('reconHeading')}</caption>
            <thead>
              <tr>
                <th scope="col" className={th}>
                  {t('colIssue')}
                </th>
                <th scope="col" className={th}>
                  {t('colRefs')}
                </th>
                <th scope="col" className={th}>
                  {t('colExpected')}
                </th>
                <th scope="col" className={th}>
                  {t('colActual')}
                </th>
              </tr>
            </thead>
            <tbody>
              {report.discrepancies.map((d, i) => (
                <tr key={`${d.type}-${i}`} className="border-t border-border">
                  <th scope="row" className={`${td} text-start font-normal`}>
                    {NEW_ISSUES.has(d.type) ? tw(`issue_${d.type}`) : t(`issue_${d.type}`)}
                  </th>
                  <td className={`${td} font-mono text-xs break-all`}>{discrepancyRefs(d)}</td>
                  <td className={`${td} tabular-nums`}>
                    {d.expectedPaise === undefined ? '—' : formatInrFromPaise(d.expectedPaise)}
                  </td>
                  <td className={`${td} tabular-nums`}>
                    {d.actualPaise === undefined ? '—' : formatInrFromPaise(d.actualPaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {report.truncated ? (
        <p className="text-xs text-muted-foreground">{t('reconTruncated')}</p>
      ) : null}
    </section>
  );
}

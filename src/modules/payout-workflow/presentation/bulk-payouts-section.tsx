'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type {
  BulkPreviewDto,
  BulkRunResultDto,
} from '@/modules/payout-workflow/application/bulk-payout-service';
import { formatInrFromPaise } from '@/shared/utils/format';

type ApiError = { error?: { message?: string } };

/**
 * "Create payouts for all drivers with a balance": preview first (nothing is written), then confirm.
 * The server derives one idempotency key per driver and IST day, so confirming twice cannot pay twice.
 */
export function BulkPayoutsSection({ onDone }: { onDone: () => Promise<void> | void }) {
  const t = useTranslations('payoutWorkflow');
  const [preview, setPreview] = useState<BulkPreviewDto | null>(null);
  const [result, setResult] = useState<BulkRunResultDto | null>(null);
  const [busy, setBusy] = useState<'preview' | 'run' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const [names, setNames] = useState<Map<string, string>>(new Map());

  const th = 'px-2 py-2 text-start text-xs font-semibold text-muted-foreground whitespace-nowrap';
  const td = 'px-2 py-2 text-sm align-top tabular-nums';

  async function loadPreview() {
    setBusy('preview');
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/admin/settlements/bulk', { cache: 'no-store' });
      const json = (await res.json().catch(() => null)) as
        (ApiError & { preview?: BulkPreviewDto }) | null;
      if (!res.ok || !json?.preview) {
        setError(json?.error?.message ?? t('genericError'));
        return;
      }
      setNames(new Map(json.preview.rows.map((r) => [r.driverProfileId, r.name])));
      setPreview(json.preview);
    } catch {
      setError(t('genericError'));
    } finally {
      setBusy(null);
    }
  }

  async function confirm() {
    if (!preview || inFlight.current) return;
    const ids = preview.rows.filter((r) => r.eligible).map((r) => r.driverProfileId);
    if (ids.length === 0) return;
    inFlight.current = true;
    setBusy('run');
    setError(null);
    try {
      const res = await fetch('/api/admin/settlements/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true, driverProfileIds: ids }),
      });
      const json = (await res.json().catch(() => null)) as
        (ApiError & { result?: BulkRunResultDto }) | null;
      if (!res.ok || !json?.result) {
        setError(json?.error?.message ?? t('genericError'));
        return;
      }
      setResult(json.result);
      setPreview(null);
      await onDone();
    } catch {
      setError(t('genericError'));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  return (
    <section
      className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-3 min-w-0"
      aria-labelledby="bulk-heading"
      data-testid="bulk-payouts"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="bulk-heading" className="font-heading text-lg font-bold text-primary">
          {t('bulkHeading')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            data-testid="bulk-preview"
            disabled={busy !== null}
            onClick={() => void loadPreview()}
          >
            {t('bulkPreviewButton')}
          </Button>
          <Button asChild variant="outline" size="sm">
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download is an API route */}
            <a href="/api/admin/settlements/export?type=settlement_run">{t('settlementRunCsv')}</a>
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t('bulkIntro')}</p>

      {error ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {preview ? (
        preview.rows.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">{t('bulkNone')}</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px]" data-testid="bulk-preview-table">
                <caption className="sr-only">{t('bulkHeading')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      {t('colDriver')}
                    </th>
                    <th scope="col" className={th}>
                      {t('colOnlineNet')}
                    </th>
                    <th scope="col" className={th}>
                      {t('colFees')}
                    </th>
                    <th scope="col" className={th}>
                      {t('colDuesRecovered')}
                    </th>
                    <th scope="col" className={th}>
                      {t('colFinalAmount')}
                    </th>
                    <th scope="col" className={th}>
                      {t('colAccount')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.driverProfileId} className="border-t border-border">
                      <th scope="row" className="px-2 py-2 text-start text-sm font-medium">
                        {r.name}
                      </th>
                      <td className={td}>{formatInrFromPaise(r.pendingNetPaise)}</td>
                      <td className={td}>{formatInrFromPaise(r.feeNetPaise)}</td>
                      <td className={td}>{formatInrFromPaise(r.cashDuesRecoveredPreviewPaise)}</td>
                      <td className={`${td} font-bold`}>
                        {formatInrFromPaise(r.payoutPreviewPaise)}
                      </td>
                      <td className="px-2 py-2 text-sm">
                        {r.hasPayoutAccount ? (
                          <Badge variant="success">{t('accountPresent')}</Badge>
                        ) : (
                          <Badge variant="destructive">{t('accountAbsent')}</Badge>
                        )}
                        {!r.eligible ? (
                          <span className="ms-2 text-xs text-muted-foreground">
                            {t('notIncluded')}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm" data-testid="bulk-preview-total">
              {t('bulkTotal', {
                count: preview.totals.eligibleCount,
                amount: formatInrFromPaise(preview.totals.payoutPaise),
                recovered: formatInrFromPaise(preview.totals.cashDuesRecoveredPaise),
              })}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                data-testid="bulk-confirm"
                disabled={busy !== null || preview.totals.eligibleCount === 0}
                onClick={() => void confirm()}
              >
                {t('bulkConfirm', { count: preview.totals.eligibleCount })}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => setPreview(null)}
              >
                {t('cancel')}
              </Button>
            </div>
          </>
        )
      ) : null}

      {result ? (
        <div role="status" className="flex flex-col gap-1 text-sm" data-testid="bulk-result">
          <p className="font-medium">
            {t('bulkResult', {
              count: result.createdCount,
              amount: formatInrFromPaise(result.totalPaise),
            })}
          </p>
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {result.items
              .filter((i) => i.status !== 'created')
              .map((i) => (
                <li key={i.driverProfileId}>
                  {names.get(i.driverProfileId) ?? i.driverProfileId}: {t(`bulkItem_${i.status}`)}
                  {i.message ? ` (${i.message})` : ''}
                </li>
              ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

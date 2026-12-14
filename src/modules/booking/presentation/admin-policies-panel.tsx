'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import {
  POLICY_BOUNDS,
  type BookingPolicySettings,
  type PolicyField,
} from '@/modules/booking/domain/booking-policy';
import type { BookingPolicyDto } from '@/modules/booking/infrastructure/booking-policy-settings';
import type {
  NoShowReportRowDto,
  StruckDriverDto,
} from '@/modules/booking/infrastructure/booking-policy-admin-repository';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { formatInrFromPaise } from '@/shared/utils/format';

const FIELDS: ReadonlyArray<{ field: PolicyField; label: string; help: string }> = [
  {
    field: 'freeCancelHoursBeforeStart',
    label: 'fieldFreeCancelHours',
    help: 'helpFreeCancelHours',
  },
  { field: 'lateCancelFeePercent', label: 'fieldLateFeePercent', help: 'helpLateFeePercent' },
  { field: 'noShowWaitMinutes', label: 'fieldNoShowWait', help: 'helpNoShowWait' },
  { field: 'paidRequestExpiryMinutes', label: 'fieldExpiryMinutes', help: 'helpExpiryMinutes' },
  {
    field: 'paidRequestExpiryBeforeStartMinutes',
    label: 'fieldExpiryBeforeStart',
    help: 'helpExpiryBeforeStart',
  },
];

export function AdminPoliciesPanel({
  initialPolicy,
  initialReports,
  initialStrikes,
}: {
  initialPolicy: BookingPolicyDto;
  initialReports: NoShowReportRowDto[];
  initialStrikes: StruckDriverDto[];
}) {
  const t = useTranslations('bookingPolicy');
  const format = useFormatter();
  const router = useRouter();

  const [policy, setPolicy] = useState(initialPolicy);
  const [form, setForm] = useState<Record<PolicyField, string>>(() => toForm(initialPolicy));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [reports, setReports] = useState(initialReports);
  const [strikes, setStrikes] = useState(initialStrikes);
  const [target, setTarget] = useState<NoShowReportRowDto | null>(null);
  const [reason, setReason] = useState('');
  const [reversing, setReversing] = useState(false);
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [reverseNotice, setReverseNotice] = useState<string | null>(null);

  const when = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    });

  function validate(): Record<string, number> | string {
    const out: Record<string, number> = {};
    for (const { field } of FIELDS) {
      const raw = form[field].trim();
      const n = Number(raw);
      const { min, max } = POLICY_BOUNDS[field];
      if (raw === '' || !Number.isInteger(n) || n < min || n > max) {
        return t('adminRange', { min, max });
      }
      out[field] = n;
    }
    return out;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const v = validate();
    if (typeof v === 'string') return setMessage({ kind: 'error', text: v });
    setSaving(true);
    try {
      const res = await fetch('/api/admin/policies', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(v),
      });
      const json = (await res.json().catch(() => null)) as {
        policy?: BookingPolicyDto;
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.policy) {
        return setMessage({ kind: 'error', text: json?.error?.message ?? t('adminSaveError') });
      }
      setPolicy(json.policy);
      setForm(toForm(json.policy));
      setMessage({ kind: 'ok', text: t('adminSaved') });
    } catch {
      setMessage({ kind: 'error', text: t('adminSaveError') });
    } finally {
      setSaving(false);
    }
  }

  async function reverse() {
    if (!target) return;
    setReversing(true);
    setReverseError(null);
    try {
      const res = await fetch(`/api/admin/bookings/${target.bookingId}/no-show/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const json = (await res.json().catch(() => null)) as {
        result?: { feeRefund: string };
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        return setReverseError(json?.error?.message ?? t('reverseError'));
      }
      setReverseNotice(
        json?.result?.feeRefund === 'PENDING' ? t('reverseDoneRefundPending') : t('reverseDone')
      );
      setTarget(null);
      setReason('');
      const list = await fetch('/api/admin/no-show-reports', { cache: 'no-store' });
      if (list.ok) {
        const d = (await list.json()) as {
          reports: NoShowReportRowDto[];
          strikes: StruckDriverDto[];
        };
        setReports(d.reports);
        setStrikes(d.strikes);
      }
      router.refresh();
    } catch {
      setReverseError(t('reverseError'));
    } finally {
      setReversing(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card data-testid="policy-settings-card">
        <CardHeader>
          <CardTitle>{t('adminSettingsTitle')}</CardTitle>
          <CardDescription>
            {policy.updatedAt
              ? t('adminLastUpdated', { when: when(policy.updatedAt) })
              : t('adminNeverChanged')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={save} className="space-y-5 max-w-2xl" noValidate>
            {FIELDS.map(({ field, label, help }) => {
              const { min, max } = POLICY_BOUNDS[field];
              return (
                <div key={field} className="space-y-1.5">
                  <label
                    htmlFor={`policy-${field}`}
                    className="text-sm font-medium text-foreground"
                  >
                    {t(label)}
                  </label>
                  <Input
                    id={`policy-${field}`}
                    data-testid={`policy-${field}`}
                    type="number"
                    inputMode="numeric"
                    min={min}
                    max={max}
                    step={1}
                    value={form[field]}
                    aria-describedby={`policy-${field}-help`}
                    onChange={(e) => setForm((f) => ({ ...f, [field]: e.target.value }))}
                  />
                  <p id={`policy-${field}-help`} className="text-xs text-muted-foreground">
                    {t(help)}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {t('adminEffective', { value: policy[field] })} ·{' '}
                    {t('adminDefault', { value: policy.defaults[field] })} ·{' '}
                    {t('adminRange', { min, max })}
                  </p>
                </div>
              );
            })}
            {message ? (
              <p
                role={message.kind === 'error' ? 'alert' : 'status'}
                data-testid="policy-message"
                className={
                  message.kind === 'error' ? 'text-sm text-destructive' : 'text-sm text-success'
                }
              >
                {message.text}
              </p>
            ) : null}
            <Button type="submit" disabled={saving} data-testid="policy-save">
              {t('adminSave')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card data-testid="no-show-reports-card">
        <CardHeader>
          <CardTitle>{t('reportsTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {reverseNotice ? (
            <p role="status" className="mb-3 text-sm text-success">
              {reverseNotice}
            </p>
          ) : null}
          {reports.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('reportsEmpty')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-xs text-muted-foreground">
                    {(
                      [
                        'colBooking',
                        'colParty',
                        'colReporter',
                        'colNote',
                        'colStatus',
                        'colFee',
                        'colDate',
                        'colAction',
                      ] as const
                    ).map((c) => (
                      <th key={c} scope="col" className="px-2 py-2 text-start font-semibold">
                        {t(c)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {reports.map((r) => (
                    <tr key={r.id} className="border-b border-border align-top">
                      <td className="px-2 py-2 font-mono text-xs tabular-nums">{r.bookingRef}</td>
                      <td className="px-2 py-2">
                        {r.party === 'CUSTOMER' ? t('partyCustomer') : t('partyDriver')}
                      </td>
                      <td className="px-2 py-2">{r.reporterName}</td>
                      <td className="px-2 py-2 max-w-48 break-words">{r.note ?? '-'}</td>
                      <td className="px-2 py-2">
                        <Badge variant={r.status === 'APPLIED' ? 'gold' : 'outline'}>
                          {r.status === 'APPLIED' ? t('statusApplied') : t('statusReversed')}
                        </Badge>
                      </td>
                      <td className="px-2 py-2 tabular-nums">
                        {r.feePaise > 0 ? formatInrFromPaise(r.feePaise) : '-'}
                        {r.feeInPayout ? (
                          <span className="block text-xs text-muted-foreground">
                            {t('feeInPayout')}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 text-xs">{when(r.createdAt)}</td>
                      <td className="px-2 py-2">
                        {r.status === 'APPLIED' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            data-testid={`reverse-${r.bookingRef}`}
                            onClick={() => {
                              setReverseError(null);
                              setReverseNotice(null);
                              setTarget(r);
                            }}
                          >
                            {t('reverseButton')}
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card data-testid="strikes-card">
        <CardHeader>
          <CardTitle>{t('strikesTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {strikes.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('strikesEmpty')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {strikes.map((d) => (
                <li
                  key={d.driverProfileId}
                  className="flex items-center justify-between py-2 text-sm"
                >
                  <span>{d.name}</span>
                  <Badge variant="destructive" className="tabular-nums">
                    {t('colStrikes')}: {d.noShowStrikes}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(target)} onOpenChange={(o) => !o && !reversing && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('reverseTitle')}</DialogTitle>
            <DialogDescription>{t('reverseDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor="reverse-reason" className="text-sm font-medium">
              {t('reverseReasonLabel')}
            </label>
            <Input
              id="reverse-reason"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {reverseError ? (
            <p role="alert" className="text-sm text-destructive">
              {reverseError}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Button variant="outline" onClick={() => setTarget(null)} disabled={reversing}>
              {t('reverseCancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={reverse}
              disabled={reversing || reason.trim().length < 5}
              data-testid="reverse-confirm"
            >
              {t('reverseConfirm')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function toForm(p: BookingPolicySettings): Record<PolicyField, string> {
  return {
    freeCancelHoursBeforeStart: String(p.freeCancelHoursBeforeStart),
    lateCancelFeePercent: String(p.lateCancelFeePercent),
    noShowWaitMinutes: String(p.noShowWaitMinutes),
    paidRequestExpiryMinutes: String(p.paidRequestExpiryMinutes),
    paidRequestExpiryBeforeStartMinutes: String(p.paidRequestExpiryBeforeStartMinutes),
  };
}

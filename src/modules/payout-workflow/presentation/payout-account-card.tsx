'use client';

import { useState } from 'react';
import { Landmark } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  maskAccountNumber,
  payoutAccountSchema,
  type MaskedPayoutAccountDto,
} from '@/modules/payout-workflow/domain/payout-account';

type ApiError = { error?: { message?: string } };

/**
 * Driver's own payout account. The full account number is write-only here: after saving, only the
 * holder name, the last 4 digits, the IFSC and the UPI ID are ever shown again.
 */
export function PayoutAccountCard({ initial }: { initial: MaskedPayoutAccountDto | null }) {
  const t = useTranslations('payoutWorkflow');
  const [account, setAccount] = useState(initial);
  const [editing, setEditing] = useState(initial === null);
  const [holder, setHolder] = useState(initial?.accountHolderName ?? '');
  const [number, setNumber] = useState('');
  const [confirmNumber, setConfirmNumber] = useState('');
  const [ifsc, setIfsc] = useState(initial?.ifsc ?? '');
  const [upi, setUpi] = useState(initial?.upiId ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (number.trim() !== confirmNumber.trim()) {
      setMessage({ kind: 'error', text: t('accountMismatch') });
      return;
    }
    const parsed = payoutAccountSchema.safeParse({
      accountHolderName: holder,
      accountNumber: number,
      ifsc,
      ...(upi.trim() ? { upiId: upi } : {}),
    });
    if (!parsed.success) {
      setMessage({ kind: 'error', text: parsed.error.issues[0]?.message ?? t('genericError') });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/driver/payout-account', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      const json = (await res.json().catch(() => null)) as
        (ApiError & { account?: MaskedPayoutAccountDto }) | null;
      if (!res.ok || !json?.account) {
        setMessage({ kind: 'error', text: json?.error?.message ?? t('genericError') });
        return;
      }
      setAccount(json.account);
      setNumber('');
      setConfirmNumber('');
      setEditing(false);
      setMessage({ kind: 'ok', text: t('saved') });
    } catch {
      setMessage({ kind: 'error', text: t('genericError') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="rounded-xl border-2 border-primary bg-surface-white p-4 flex flex-col gap-3"
      aria-labelledby="pa-heading"
      data-testid="payout-account-card"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Landmark className="h-5 w-5 text-primary shrink-0" aria-hidden="true" />
          <h2 id="pa-heading" className="font-heading text-base font-bold text-primary">
            {t('accountTitle')}
          </h2>
        </div>
        <Badge variant={account ? 'success' : 'outline'} className="shrink-0">
          {account ? t('accountStatusAdded') : t('accountStatusMissing')}
        </Badge>
      </div>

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

      {account && !editing ? (
        <>
          <dl className="grid gap-2 text-sm" data-testid="payout-account-masked">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t('holderLabel')}</dt>
              <dd className="font-medium text-end break-words min-w-0">
                {account.accountHolderName}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t('accountNumberLabel')}</dt>
              <dd className="font-mono" dir="ltr">
                {maskAccountNumber(account.accountLast4)}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t('ifscLabel')}</dt>
              <dd className="font-mono" dir="ltr">
                {account.ifsc}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t('upiLabel')}</dt>
              <dd className="font-mono break-all text-end" dir="ltr">
                {account.upiId ?? t('upiNone')}
              </dd>
            </div>
          </dl>
          <p className="text-xs text-muted-foreground">{t('accountPrivacyNote')}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => {
              setEditing(true);
              setMessage(null);
            }}
          >
            {t('changeAccount')}
          </Button>
        </>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t('accountTitle')}>
          <p className="text-sm text-muted-foreground">{t('accountIntro')}</p>
          <div className="space-y-1.5">
            <label htmlFor="pa-holder" className="text-sm font-medium">
              {t('holderLabel')}
            </label>
            <Input
              id="pa-holder"
              value={holder}
              onChange={(e) => setHolder(e.target.value)}
              maxLength={80}
              required
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pa-account" className="text-sm font-medium">
              {t('accountNumberLabel')}
            </label>
            <Input
              id="pa-account"
              value={number}
              onChange={(e) => setNumber(e.target.value.replace(/\s+/g, ''))}
              inputMode="numeric"
              pattern="[0-9]{9,18}"
              maxLength={18}
              required
              autoComplete="off"
              dir="ltr"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pa-account-confirm" className="text-sm font-medium">
              {t('accountNumberConfirmLabel')}
            </label>
            <Input
              id="pa-account-confirm"
              value={confirmNumber}
              onChange={(e) => setConfirmNumber(e.target.value.replace(/\s+/g, ''))}
              inputMode="numeric"
              maxLength={18}
              required
              autoComplete="off"
              dir="ltr"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pa-ifsc" className="text-sm font-medium">
              {t('ifscLabel')}
            </label>
            <Input
              id="pa-ifsc"
              value={ifsc}
              onChange={(e) => setIfsc(e.target.value.toUpperCase().replace(/\s+/g, ''))}
              maxLength={11}
              required
              autoComplete="off"
              dir="ltr"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="pa-upi" className="text-sm font-medium">
              {t('upiLabelOptional')}
            </label>
            <Input
              id="pa-upi"
              value={upi}
              onChange={(e) => setUpi(e.target.value.trim())}
              maxLength={80}
              autoComplete="off"
              dir="ltr"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy}>
              {t('saveAccount')}
            </Button>
            {account ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditing(false);
                  setMessage(null);
                }}
              >
                {t('cancel')}
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </section>
  );
}

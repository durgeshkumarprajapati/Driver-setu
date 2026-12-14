'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

interface Revealed {
  accountHolderName: string;
  accountNumber: string;
  ifsc: string;
  upiId: string | null;
}

type ApiError = { error?: { message?: string } };

const AUTO_HIDE_MS = 60_000;

/**
 * Explicit, audited "Reveal bank details" action for admins. Nothing is fetched until the button is
 * pressed; every reveal is logged server-side, and the details disappear again after a minute.
 */
export function RevealBankDetails({
  driverProfileId,
  accountLast4,
}: {
  driverProfileId: string;
  accountLast4: string | null;
}) {
  const t = useTranslations('payoutWorkflow');
  const [data, setData] = useState<Revealed | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return undefined;
    const timer = setTimeout(() => setData(null), AUTO_HIDE_MS);
    return () => clearTimeout(timer);
  }, [data]);

  async function reveal() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/settlements/drivers/${encodeURIComponent(driverProfileId)}/payout-account/reveal`,
        { method: 'POST', cache: 'no-store' }
      );
      const json = (await res.json().catch(() => null)) as
        (ApiError & { account?: Revealed }) | null;
      if (!res.ok || !json?.account) {
        setError(json?.error?.message ?? t('genericError'));
        return;
      }
      setData(json.account);
    } catch {
      setError(t('genericError'));
    } finally {
      setBusy(false);
    }
  }

  if (data) {
    return (
      <div
        className="rounded-lg border border-border bg-background p-3 text-xs flex flex-col gap-1"
        data-testid={`revealed-${driverProfileId}`}
      >
        <p>
          <span className="text-muted-foreground">{t('holderLabel')}: </span>
          {data.accountHolderName}
        </p>
        <p dir="ltr" className="text-start">
          <span className="text-muted-foreground">{t('accountNumberLabel')}: </span>
          <span className="font-mono select-all">{data.accountNumber}</span>
        </p>
        <p dir="ltr" className="text-start">
          <span className="text-muted-foreground">{t('ifscLabel')}: </span>
          <span className="font-mono select-all">{data.ifsc}</span>
        </p>
        <p dir="ltr" className="text-start">
          <span className="text-muted-foreground">{t('upiLabel')}: </span>
          <span className="font-mono select-all">{data.upiId ?? t('upiNone')}</span>
        </p>
        <p className="text-muted-foreground">{t('revealLoggedNote')}</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() => setData(null)}
        >
          {t('hideBankDetails')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="self-start"
        disabled={busy || accountLast4 === null}
        onClick={() => void reveal()}
      >
        {t('revealBankDetails')}
      </Button>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

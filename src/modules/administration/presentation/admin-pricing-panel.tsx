'use client';

import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AdminPricingConfigDto } from '@/modules/administration/infrastructure/admin-repository';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface AdminPricingPanelProps {
  initialPricing: AdminPricingConfigDto;
}

export function AdminPricingPanel({ initialPricing }: AdminPricingPanelProps) {
  const t = useTranslations('admin');

  const [cityHourlyInr, setCityHourlyInr] = useState(
    String(Math.round(initialPricing.cityHourlyBasePaise / 100))
  );
  const [commissionPct, setCommissionPct] = useState(
    String((initialPricing.platformCommissionBps / 100).toFixed(2))
  );
  const [updatedAt, setUpdatedAt] = useState<string | null>(initialPricing.updatedAt);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const cityHourlyBasePaise = Math.round(Number(cityHourlyInr) * 100);
      const platformCommissionBps = Math.round(Number(commissionPct) * 100);

      const res = await fetch('/api/admin/pricing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cityHourlyBasePaise,
          platformCommissionBps,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        pricing?: AdminPricingConfigDto;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.pricing) {
        setErrorMsg(json?.error?.message ?? t('pricingError'));
        return;
      }

      setCityHourlyInr(String(Math.round(json.pricing.cityHourlyBasePaise / 100)));
      setCommissionPct(String((json.pricing.platformCommissionBps / 100).toFixed(2)));
      setUpdatedAt(json.pricing.updatedAt);
      setSuccessMsg(t('pricingSaved'));
    } catch {
      setErrorMsg(t('pricingError'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SlidersHorizontal className="h-5 w-5 text-primary" />
          <span>{t('pricingTitle')}</span>
        </CardTitle>
        <CardDescription>{t('demoPricingNotice')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4 max-w-lg">
          <div className="space-y-1.5">
            <label htmlFor="pricing-hourly" className="text-sm font-medium text-foreground">
              {t('cityHourlyBaseInr')}
            </label>
            <Input
              id="pricing-hourly"
              type="number"
              min={10}
              max={10000}
              step="1"
              value={cityHourlyInr}
              onChange={(e) => setCityHourlyInr(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pricing-commission" className="text-sm font-medium text-foreground">
              {t('commissionPercent')}
            </label>
            <Input
              id="pricing-commission"
              type="number"
              min={0}
              max={50}
              step="0.25"
              value={commissionPct}
              onChange={(e) => setCommissionPct(e.target.value)}
              required
            />
            <p className="text-xs text-muted-foreground">{t('commissionBpsHint')}</p>
          </div>

          {updatedAt ? (
            <p className="text-xs text-muted-foreground font-mono">
              {t('lastUpdated')}: {updatedAt}
            </p>
          ) : null}

          {errorMsg ? (
            <p
              role="alert"
              className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {errorMsg}
            </p>
          ) : null}
          {successMsg ? (
            <p
              role="status"
              className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700"
            >
              {successMsg}
            </p>
          ) : null}

          <Button type="submit" disabled={saving}>
            {saving ? t('savingPricing') : t('savePricing')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

'use client';

import { useState } from 'react';
import { Calculator } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { calculateFareCommissionBreakdownPaise } from '@/modules/payment/domain/fare-calculator';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface FareCommissionCalculatorProps {
  hourlyBasePaise: number;
  commissionBps: number;
  isDemoData: boolean;
}

function formatInr(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function FareCommissionCalculator({
  hourlyBasePaise,
  commissionBps,
  isDemoData,
}: FareCommissionCalculatorProps) {
  const t = useTranslations('calculator');
  const [hours, setHours] = useState(4);

  const safeHours = Number.isInteger(hours) ? Math.min(Math.max(hours, 1), 72) : 4;
  const breakdown = calculateFareCommissionBreakdownPaise({
    hourlyBasePaise,
    durationHours: safeHours,
    commissionBps,
  });

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Calculator className="h-5 w-5 text-primary" />
            <span>{t('pageTitle')}</span>
          </CardTitle>
          <CardDescription>{t('pageSubtitle')}</CardDescription>
        </div>
        {isDemoData ? <Badge variant="gold">{t('demoBadge')}</Badge> : null}
      </CardHeader>

      <CardContent className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label htmlFor="calc-hours" className="text-sm font-medium text-foreground">
              {t('durationLabel')}
            </label>
            <Input
              id="calc-hours"
              type="number"
              min={1}
              max={72}
              value={hours}
              onChange={(e) => setHours(Number(e.target.value) || 1)}
            />
          </div>

          <div className="rounded-lg border border-border p-3">
            <p className="text-xs text-muted-foreground">{t('hourlyRateLabel')}</p>
            <p className="font-mono text-lg font-bold text-primary tabular-nums">
              {formatInr(hourlyBasePaise)}/hr
            </p>
          </div>

          <div className="rounded-lg border border-border p-3">
            <p className="text-xs text-muted-foreground">{t('commissionRateLabel')}</p>
            <p className="font-mono text-lg font-bold text-primary tabular-nums">
              {(commissionBps / 100).toFixed(2)}%
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl bg-primary text-primary-foreground p-4 space-y-1">
            <p className="text-xs opacity-80">{t('grossFareLabel')}</p>
            <p className="font-mono text-2xl font-bold tabular-nums">
              {formatInr(breakdown.grossFarePaise)}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-surface-white p-4 space-y-1">
            <p className="text-xs text-muted-foreground">{t('commissionAmountLabel')}</p>
            <p className="font-mono text-2xl font-bold text-foreground tabular-nums">
              {formatInr(breakdown.platformCommissionPaise)}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-surface-white p-4 space-y-1">
            <p className="text-xs text-muted-foreground">{t('driverPayoutLabel')}</p>
            <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
              {formatInr(breakdown.estimatedDriverPayoutPaise)}
            </p>
          </div>
        </div>

        <p className="text-xs text-muted-foreground">{t('taxDisclaimer')}</p>

        <div>
          <Button asChild>
            <Link href="/drivers">{t('bookNowCta')}</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

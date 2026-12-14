'use client';

import { useState } from 'react';
import { Tag } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { OfferCouponDto } from '@/modules/offers/domain/offer-rules';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface AdminOffersPanelProps {
  initialOffers: OfferCouponDto[];
}

const SELECT_CLASS =
  'flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function AdminOffersPanel({ initialOffers }: AdminOffersPanelProps) {
  const t = useTranslations('offers');
  const [offers, setOffers] = useState<OfferCouponDto[]>(initialOffers);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED_PAISE'>('PERCENTAGE');
  const [discountValue, setDiscountValue] = useState('1000');
  const [minBookingPaise, setMinBookingPaise] = useState('10000');
  const [validDays, setValidDays] = useState('30');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setErr(null);

    try {
      const now = new Date();
      const until = new Date(now.getTime() + Number(validDays) * 86_400_000);
      const res = await fetch('/api/admin/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          title,
          discountType,
          discountValue: Number(discountValue),
          minBookingPaise: Number(minBookingPaise),
          perCustomerLimit: 1,
          validFrom: now.toISOString(),
          validUntil: until.toISOString(),
          isActive: true,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        offer?: OfferCouponDto;
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.offer) {
        setErr(json?.error?.message ?? t('createError'));
        return;
      }
      setOffers((prev) => [json.offer!, ...prev]);
      setCode('');
      setTitle('');
      setMsg(t('createdSuccess'));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(offer: OfferCouponDto) {
    setBusyId(offer.id);
    try {
      const res = await fetch(`/api/admin/offers/${offer.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !offer.isActive }),
      });
      const json = (await res.json().catch(() => null)) as { offer?: OfferCouponDto } | null;
      if (res.ok && json?.offer) {
        setOffers((prev) => prev.map((o) => (o.id === offer.id ? json.offer! : o)));
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Tag className="h-4 w-4 text-primary" />
            <span>{t('createTitle')}</span>
          </CardTitle>
          <CardDescription>{t('pageSubtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-3">
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder={t('codePlaceholder')}
              className="font-mono uppercase"
              required
              minLength={3}
              maxLength={24}
            />
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('titlePlaceholder')}
              required
              minLength={3}
              maxLength={100}
            />
            <select
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value as 'PERCENTAGE' | 'FIXED_PAISE')}
              className={SELECT_CLASS}
            >
              <option value="PERCENTAGE">{t('typePERCENTAGE')}</option>
              <option value="FIXED_PAISE">{t('typeFIXED_PAISE')}</option>
            </select>
            <div className="grid grid-cols-2 gap-3">
              <Input
                type="number"
                min={1}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                aria-label={t('discountValue')}
                required
              />
              <Input
                type="number"
                min={0}
                value={minBookingPaise}
                onChange={(e) => setMinBookingPaise(e.target.value)}
                aria-label={t('minBookingPaise')}
                required
              />
            </div>
            <Input
              type="number"
              min={1}
              max={365}
              value={validDays}
              onChange={(e) => setValidDays(e.target.value)}
              aria-label={t('validUntil')}
              required
            />
            {err ? <p className="text-xs text-destructive">{err}</p> : null}
            {msg ? <p className="text-xs text-emerald-700">{msg}</p> : null}
            <Button type="submit" disabled={saving} className="w-full">
              {t('createButton')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle>{t('pageTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {offers.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">{t('emptyOffers')}</p>
          ) : (
            offers.map((o) => (
              <div
                key={o.id}
                className="rounded-lg border border-border p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-primary">{o.code}</span>
                    <Badge variant={o.isActive ? 'success' : 'outline'}>
                      {o.isActive ? t('activeBadge') : t('inactiveBadge')}
                    </Badge>
                  </div>
                  <p className="text-sm text-foreground">{o.title}</p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {o.discountType}: {o.discountValue} · Used: {o.usedCount}
                    {o.maxTotalUses ? `/${o.maxTotalUses}` : ''}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyId === o.id}
                  onClick={() => toggleActive(o)}
                >
                  {o.isActive ? t('deactivate') : t('activate')}
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

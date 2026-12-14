'use client';

import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { LOCALE_METADATA, SUPPORTED_LOCALES, type AppLocale } from '@/config/locales';
import { usePathname, useRouter } from '@/i18n/navigation';
import type { CustomerPreferencesDto } from '@/modules/customer/domain/customer-preferences';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function CustomerPreferencesPanel({
  initialPreferences,
}: {
  initialPreferences: CustomerPreferencesDto;
}) {
  const t = useTranslations('customer');
  const router = useRouter();
  const pathname = usePathname();

  const [prefs, setPrefs] = useState<CustomerPreferencesDto>(initialPreferences);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch('/api/customer/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preferredLocale: prefs.preferredLocale,
          preferredChannel: prefs.preferredChannel,
          emailNotifications: prefs.emailNotifications,
          smsNotifications: prefs.smsNotifications,
          whatsappNotifications: prefs.whatsappNotifications,
          bookingUpdatesEnabled: prefs.bookingUpdatesEnabled,
          marketingConsent: prefs.marketingConsent,
          timeDisplayFormat: prefs.timeDisplayFormat,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        preferences?: CustomerPreferencesDto;
        error?: { message?: string };
      } | null;

      if (!res.ok || !data?.preferences) {
        setErrorMsg(data?.error?.message ?? t('errorGeneric'));
        return;
      }

      setPrefs(data.preferences);
      setSuccessMsg(t('preferencesSaved'));

      if (data.preferences.preferredLocale !== initialPreferences.preferredLocale) {
        router.replace(pathname, { locale: data.preferences.preferredLocale });
      }
    } catch {
      setErrorMsg(t('errorGeneric'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('preferencesTitle')}</CardTitle>
        <CardDescription>{t('preferencesDesc')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          {errorMsg ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive-container px-3 py-2 text-sm text-[#68000b]"
            >
              {errorMsg}
            </div>
          ) : null}
          {successMsg ? (
            <div
              role="status"
              className="rounded-lg border border-success/30 bg-success-container px-3 py-2 text-sm text-[#003822]"
            >
              {successMsg}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground">
                {t('preferredLocaleLabel')}
              </label>
              <Select
                value={prefs.preferredLocale}
                onValueChange={(v) => setPrefs((p) => ({ ...p, preferredLocale: v as AppLocale }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SUPPORTED_LOCALES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {LOCALE_METADATA[code].nativeName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground">
                {t('preferredChannelLabel')}
              </label>
              <Select
                value={prefs.preferredChannel}
                onValueChange={(v) =>
                  setPrefs((p) => ({
                    ...p,
                    preferredChannel: v as CustomerPreferencesDto['preferredChannel'],
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="EMAIL">{t('channelEmail')}</SelectItem>
                  <SelectItem value="SMS">{t('channelSms')}</SelectItem>
                  <SelectItem value="WHATSAPP">{t('channelWhatsapp')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground">
                {t('timeDisplayFormat')}
              </label>
              <Select
                value={prefs.timeDisplayFormat}
                onValueChange={(v) =>
                  setPrefs((p) => ({
                    ...p,
                    timeDisplayFormat: v as CustomerPreferencesDto['timeDisplayFormat'],
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="HOUR_12">{t('time12h')}</SelectItem>
                  <SelectItem value="HOUR_24">{t('time24h')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-3 border-t border-border pt-4">
            <label className="flex items-center gap-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.emailNotifications}
                onChange={(e) => setPrefs((p) => ({ ...p, emailNotifications: e.target.checked }))}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              <span>{t('emailNotifications')}</span>
            </label>

            <label className="flex items-center gap-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.smsNotifications}
                onChange={(e) => setPrefs((p) => ({ ...p, smsNotifications: e.target.checked }))}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              <span>{t('smsNotifications')}</span>
            </label>

            <label className="flex items-center gap-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.whatsappNotifications}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, whatsappNotifications: e.target.checked }))
                }
                className="h-4 w-4 rounded border-input accent-primary"
              />
              <span>{t('whatsappNotifications')}</span>
            </label>

            <label className="flex items-center gap-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.bookingUpdatesEnabled}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, bookingUpdatesEnabled: e.target.checked }))
                }
                className="h-4 w-4 rounded border-input accent-primary"
              />
              <span>{t('bookingUpdatesEnabled')}</span>
            </label>

            <label className="flex items-center gap-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.marketingConsent}
                onChange={(e) => setPrefs((p) => ({ ...p, marketingConsent: e.target.checked }))}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              <span>{t('marketingConsent')}</span>
            </label>
          </div>

          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>{saving ? t('saving') : t('savePreferences')}</span>
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

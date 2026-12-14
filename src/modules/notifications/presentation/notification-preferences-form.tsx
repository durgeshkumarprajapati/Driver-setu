'use client';

import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { PreferenceCategory } from '@/modules/notifications/domain/notification-preferences';
import type { NotificationPreferencesDto } from '@/modules/notifications/infrastructure/notification-preference-repository';
import { PushNotificationToggle } from '@/modules/notifications/presentation/push-notification-toggle';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type Channel = 'push' | 'email';

interface Props {
  initial: NotificationPreferencesDto;
  /** Show the browser-permission toggle above the matrix (it controls this device only). */
  showBrowserPush?: boolean;
}

function Switch({
  id,
  label,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className="flex items-center gap-2 text-sm text-foreground data-[disabled=true]:opacity-60"
      data-disabled={disabled ? 'true' : 'false'}
    >
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        aria-checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-muted transition-colors peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 after:absolute after:start-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform after:content-[''] peer-checked:after:translate-x-5 rtl:peer-checked:after:-translate-x-5"
      />
      <span>{label}</span>
    </label>
  );
}

export function NotificationPreferencesForm({ initial, showBrowserPush = false }: Props) {
  const t = useTranslations('notifPrefs');
  const [saved, setSaved] = useState<NotificationPreferencesDto>(initial);
  const [draft, setDraft] = useState<Record<string, { push: boolean; email: boolean }>>(() =>
    Object.fromEntries(
      initial.preferences.map((p) => [p.category, { push: p.pushEnabled, email: p.emailEnabled }])
    )
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const dirty = saved.preferences.filter((p) => {
    const d = draft[p.category]!;
    return d.push !== p.pushEnabled || d.email !== p.emailEnabled;
  });

  function toggle(category: PreferenceCategory, channel: Channel, next: boolean) {
    setSuccessMsg(null);
    setDraft((prev) => ({ ...prev, [category]: { ...prev[category]!, [channel]: next } }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (dirty.length === 0) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/notifications/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preferences: dirty.map((p) => {
            const d = draft[p.category]!;
            return {
              category: p.category,
              ...(d.push !== p.pushEnabled ? { pushEnabled: d.push } : {}),
              ...(d.email !== p.emailEnabled ? { emailEnabled: d.email } : {}),
            };
          }),
        }),
      });
      const json = (await res.json().catch(() => null)) as
        (Partial<NotificationPreferencesDto> & { error?: { message?: string } }) | null;
      if (!res.ok || !json?.preferences) {
        setErrorMsg(json?.error?.message ?? t('saveError'));
        return;
      }
      setSaved(json as NotificationPreferencesDto);
      setDraft(
        Object.fromEntries(
          json.preferences.map((p) => [p.category, { push: p.pushEnabled, email: p.emailEnabled }])
        )
      );
      setSuccessMsg(t('saved'));
    } catch {
      setErrorMsg(t('saveError'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="notification-preferences">
      {showBrowserPush ? <PushNotificationToggle /> : null}
      <Card>
        <CardHeader>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('inAppAlways')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <ul className="divide-y divide-border rounded-lg border border-border">
              {saved.preferences.map((p) => {
                const d = draft[p.category]!;
                const lockHint = p.locked
                  ? p.category === 'SECURITY'
                    ? t('lockedSecurity')
                    : t('lockedKyc')
                  : null;
                return (
                  <li
                    key={p.category}
                    data-testid={`pref-row-${p.category}`}
                    className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-primary">
                        {t(`category${p.category}`)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t(`categoryDesc${p.category}`)}
                      </p>
                      {lockHint ? (
                        <p className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{lockHint}</span>
                        </p>
                      ) : null}
                      {p.legacyOff.push || p.legacyOff.email ? (
                        <p className="text-xs text-muted-foreground">{t('legacyOff')}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                      <Switch
                        id={`pref-${p.category}-push`}
                        label={t('channelPush')}
                        checked={d.push}
                        disabled={p.locked || p.legacyOff.push}
                        onChange={(v) => toggle(p.category, 'push', v)}
                      />
                      <Switch
                        id={`pref-${p.category}-email`}
                        label={t('channelEmail')}
                        checked={d.email}
                        disabled={p.locked || p.legacyOff.email}
                        onChange={(v) => toggle(p.category, 'email', v)}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>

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

            <Button type="submit" disabled={saving || dirty.length === 0} data-testid="pref-save">
              {saving ? t('saving') : t('save')}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

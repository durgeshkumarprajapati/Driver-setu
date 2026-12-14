'use client';

import { SERVICE_AREA } from '@/config/service-area';
import { useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { LOCALE_METADATA, SUPPORTED_LOCALES, type AppLocale } from '@/config/locales';
import type { CustomerOnboardingStateDto } from '@/modules/customer/infrastructure/customer-onboarding-repository';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface CustomerOnboardingWizardProps {
  initialState: CustomerOnboardingStateDto;
}

const SELECT_CLASS =
  'flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function CustomerOnboardingWizard({ initialState }: CustomerOnboardingWizardProps) {
  const t = useTranslations('onboarding');
  const tVeh = useTranslations('vehicle');

  const [step, setStep] = useState(1);
  const [state, setState] = useState<CustomerOnboardingStateDto>(initialState);

  const [fullName, setFullName] = useState(initialState.fullName);
  const defaultCity = SERVICE_AREA.city;
  const [preferredLocale, setPreferredLocale] = useState<AppLocale>(
    (SUPPORTED_LOCALES.includes(initialState.preferredLocale as AppLocale)
      ? initialState.preferredLocale
      : 'en') as AppLocale
  );
  const [emailNotifications, setEmailNotifications] = useState(initialState.emailNotifications);
  const [smsNotifications, setSmsNotifications] = useState(initialState.smsNotifications);
  const [whatsappNotifications, setWhatsappNotifications] = useState(
    initialState.whatsappNotifications
  );

  // Optional vehicle fields
  const [includeVehicle, setIncludeVehicle] = useState(false);
  const [vehNickname, setVehNickname] = useState('');
  const [vehMakeModel, setVehMakeModel] = useState('');
  const [vehReg, setVehReg] = useState('');
  const [vehTrans, setVehTrans] = useState<'MANUAL' | 'AUTOMATIC'>('MANUAL');

  // Optional primary location fields
  const [includeLocation, setIncludeLocation] = useState(false);
  const [locLine1, setLocLine1] = useState('');
  const locState = SERVICE_AREA.state;
  const [locPin, setLocPin] = useState('482001');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleComplete() {
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const payload = {
        fullName,
        defaultCity,
        preferredLocale,
        emailNotifications,
        smsNotifications,
        whatsappNotifications,
        ...(includeVehicle && vehNickname && vehMakeModel && vehReg
          ? {
              vehicle: {
                nickname: vehNickname,
                makeModel: vehMakeModel,
                registrationNumber: vehReg,
                transmission: vehTrans,
                category: 'SEDAN' as const,
                fuelType: 'PETROL' as const,
                isDefault: true,
              },
            }
          : {}),
        ...(includeLocation && locLine1
          ? {
              location: {
                label: 'HOME' as const,
                addressLine1: locLine1,
                city: defaultCity,
                state: locState,
                pinCode: locPin,
                isDefault: true,
              },
            }
          : {}),
      };

      const res = await fetch('/api/customer/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as {
        onboarding?: CustomerOnboardingStateDto;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.onboarding) {
        setErrorMsg(json?.error?.message ?? t('saveError'));
        return;
      }

      setState(json.onboarding);
      setSuccessMsg(t('completedSuccess'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            <span>{t('pageTitle')}</span>
          </CardTitle>
          <CardDescription>{t('pageSubtitle')}</CardDescription>
        </div>
        {state.onboardingCompletedAt ? (
          <Badge variant="success" className="gap-1">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{t('completedBadge')}</span>
          </Badge>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Stitch Progress Stepper */}
        <div className="rounded-xl border border-border bg-background p-4 space-y-3">
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span className="tabular-nums">{t('stepOfTotal', { step })}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { num: 1, label: t('step1Title') },
              { num: 2, label: t('step2Title') },
              { num: 3, label: t('step3Title') },
              { num: 4, label: t('step4Title') },
            ].map((item) => {
              const isActive = step === item.num;
              const isDone = step > item.num;
              return (
                <button
                  key={item.num}
                  type="button"
                  onClick={() => setStep(item.num)}
                  aria-label={t('stepAria', { step: item.num })}
                  className={`flex items-center gap-2 p-2.5 rounded-lg text-start transition-colors ${
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : isDone
                        ? 'bg-accent/20 text-primary border border-accent/50'
                        : 'bg-surface-white text-muted-foreground border border-border hover:text-primary'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                      isActive
                        ? 'bg-accent text-primary'
                        : isDone
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-foreground'
                    }`}
                  >
                    {item.num}
                  </span>
                  <span className="text-xs font-semibold truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
          <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-accent rounded-full transition-all duration-200"
              style={{ width: `${step * 25}%` }}
            />
          </div>
        </div>

        {step === 1 ? (
          <div className="space-y-4">
            <h2 className="font-heading text-lg font-bold text-primary">{t('step1Title')}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="onb-name" className="text-sm font-medium text-foreground">
                  {t('fullNameLabel')}
                </label>
                <Input
                  id="onb-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  minLength={2}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="onb-city" className="text-sm font-medium text-foreground">
                  {t('defaultCityLabel')}
                </label>
                <Input id="onb-city" value={defaultCity} readOnly required minLength={2} />
              </div>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-4">
            <h2 className="font-heading text-lg font-bold text-primary">{t('step2Title')}</h2>
            <p className="text-xs font-medium text-muted-foreground">{t('preferredLocaleLabel')}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
              {SUPPORTED_LOCALES.map((loc) => {
                const meta = LOCALE_METADATA[loc];
                const selected = preferredLocale === loc;
                return (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => setPreferredLocale(loc)}
                    className={`p-3 rounded-lg border text-start flex flex-col gap-0.5 transition-colors ${
                      selected
                        ? 'border-2 border-primary bg-primary/5'
                        : 'border-border bg-surface-white hover:border-primary/50'
                    }`}
                  >
                    <span className="font-heading text-sm font-bold text-primary">
                      {meta.nativeName}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {meta.englishName} · {meta.direction.toUpperCase()}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-4 pt-2">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={emailNotifications}
                  onChange={(e) => setEmailNotifications(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                <span>{t('emailNotifLabel')}</span>
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={smsNotifications}
                  onChange={(e) => setSmsNotifications(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                <span>{t('smsNotifLabel')}</span>
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={whatsappNotifications}
                  onChange={(e) => setWhatsappNotifications(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                <span>{t('whatsappNotifLabel')}</span>
              </label>
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="space-y-4">
            <h2 className="font-heading text-lg font-bold text-primary">{t('step3Title')}</h2>

            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={includeVehicle}
                onChange={(e) => setIncludeVehicle(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span>{t('addVehicleToggle')}</span>
            </label>

            {includeVehicle ? (
              <div className="grid gap-3 sm:grid-cols-2 rounded-lg border border-border p-4">
                <Input
                  value={vehNickname}
                  onChange={(e) => setVehNickname(e.target.value)}
                  placeholder={tVeh('nicknamePlaceholder')}
                />
                <Input
                  value={vehMakeModel}
                  onChange={(e) => setVehMakeModel(e.target.value)}
                  placeholder={tVeh('makeModelPlaceholder')}
                />
                <Input
                  value={vehReg}
                  onChange={(e) => setVehReg(e.target.value.toUpperCase())}
                  placeholder={tVeh('registrationPlaceholder')}
                  className="font-mono uppercase"
                />
                <select
                  value={vehTrans}
                  onChange={(e) => setVehTrans(e.target.value as 'MANUAL' | 'AUTOMATIC')}
                  className={SELECT_CLASS}
                >
                  <option value="MANUAL">{tVeh('transmissionMANUAL')}</option>
                  <option value="AUTOMATIC">{tVeh('transmissionAUTOMATIC')}</option>
                </select>
              </div>
            ) : null}

            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={includeLocation}
                onChange={(e) => setIncludeLocation(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span>{t('addLocationToggle')}</span>
            </label>

            {includeLocation ? (
              <div className="grid gap-3 sm:grid-cols-3 rounded-lg border border-border p-4">
                <Input
                  value={locLine1}
                  onChange={(e) => setLocLine1(e.target.value)}
                  placeholder="12 Napier Town"
                />
                <Input value={locState} readOnly placeholder="Madhya Pradesh" />
                <Input
                  value={locPin}
                  onChange={(e) => setLocPin(e.target.value)}
                  placeholder="482001"
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {step === 4 ? (
          <div className="space-y-3">
            <h2 className="font-heading text-lg font-bold text-primary">{t('step4Title')}</h2>
            <div className="rounded-lg border border-border p-4 grid gap-2 sm:grid-cols-2 text-sm">
              <p>
                <span className="text-muted-foreground">{t('fullNameLabel')}:</span>{' '}
                <strong className="text-foreground">{fullName}</strong>
              </p>
              <p>
                <span className="text-muted-foreground">{t('summaryCity')}:</span>{' '}
                <strong className="text-foreground">{defaultCity}</strong>
              </p>
              <p>
                <span className="text-muted-foreground">{t('summaryLanguage')}:</span>{' '}
                <strong className="text-foreground">
                  {LOCALE_METADATA[preferredLocale].nativeName}
                </strong>
              </p>
              <p>
                <span className="text-muted-foreground">{t('summaryVehicles')}:</span>{' '}
                <strong className="text-foreground">
                  {state.vehicleCount + (includeVehicle && vehReg ? 1 : 0)}
                </strong>
              </p>
            </div>
          </div>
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

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
          >
            <ChevronLeft className="h-4 w-4 me-1 rtl:rotate-180" />
            <span>{t('prevStep')}</span>
          </Button>

          {step < 4 ? (
            <Button type="button" onClick={() => setStep((s) => Math.min(4, s + 1))}>
              <span>{t('nextStep')}</span>
              <ChevronRight className="h-4 w-4 ms-1 rtl:rotate-180" />
            </Button>
          ) : (
            <Button type="button" disabled={saving} onClick={handleComplete}>
              {saving ? t('saving') : t('completeButton')}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

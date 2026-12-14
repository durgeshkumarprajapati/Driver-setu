'use client';

import { SERVICE_AREA } from '@/config/service-area';
import { useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { LOCALE_METADATA, SUPPORTED_LOCALES, type AppLocale } from '@/config/locales';
import { Link } from '@/i18n/navigation';
import type { DriverKycDocumentDto } from '@/modules/driver/infrastructure/driver-kyc-repository';
import type { DriverProfileDetailsDto } from '@/modules/driver/infrastructure/driver-profile-repository';
import { DriverKycPanel } from '@/modules/driver/presentation/driver-kyc-panel';
import { cn } from '@/shared/utils/cn';

const TRANSMISSIONS = ['MANUAL', 'AUTOMATIC'] as const;
type Transmission = (typeof TRANSMISSIONS)[number];

const FIELD =
  'w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-70';

interface DriverProfileWizardProps {
  fullName: string;
  mobileNumber: string;
  initialProfile: DriverProfileDetailsDto;
  initialDocuments: DriverKycDocumentDto[];
}

/**
 * Stitch "Partner Registration" in three steps. Step 1 and 3 save the public profile details
 * (city, experience, languages, localities, transmission) through PUT /api/driver/profile.
 * Step 2 is the existing private KYC submission. Not offered (no data model / policy): car segment
 * list, "Luxury & EV", Aadhaar-number entry beyond the existing masked KYC flow, payout UPI, and a
 * consent checkbox. Going live always requires admin KYC approval; saving the profile never
 * changes visibility.
 */
export function DriverProfileWizard({
  fullName,
  mobileNumber,
  initialProfile,
  initialDocuments,
}: DriverProfileWizardProps) {
  const t = useTranslations('driverReg');

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const city = SERVICE_AREA.city;
  const [years, setYears] = useState(
    initialProfile.experienceYears === null ? '' : String(initialProfile.experienceYears)
  );
  const [localities, setLocalities] = useState(initialProfile.serviceLocalities.join(', '));
  const [languages, setLanguages] = useState<string[]>(initialProfile.languagesSpoken);
  const [transmissions, setTransmissions] = useState<string[]>(
    initialProfile.transmissionExpertise
  );
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);

  const toggle = (list: string[], set: (v: string[]) => void, value: string) =>
    set(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  function validateStep1(): string[] {
    const errs: string[] = [];
    if (city.trim().length < 2) errs.push(t('errCity'));
    const n = Number(years);
    if (years.trim() === '' || !Number.isInteger(n) || n < 0 || n > 60) errs.push(t('errYears'));
    if (languages.length === 0) errs.push(t('errLanguages'));
    if (localities.split(',').filter((l) => l.trim()).length > 5) errs.push(t('errLocalities'));
    return errs;
  }

  function goTo(next: 1 | 2 | 3) {
    if (next > 1) {
      const errs = validateStep1();
      setFieldErrors(errs);
      if (errs.length > 0) {
        setStep(1);
        return;
      }
    }
    setFieldErrors([]);
    setSaved(false);
    setStep(next);
  }

  async function save() {
    const errs = validateStep1();
    if (transmissions.length === 0) errs.push(t('errTransmission'));
    setFieldErrors(errs);
    if (errs.length > 0) {
      if (validateStep1().length > 0) setStep(1);
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch('/api/driver/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          primaryCity: city.trim(),
          experienceYears: Number(years),
          languagesSpoken: languages,
          transmissionExpertise: transmissions,
          serviceLocalities: localities
            .split(',')
            .map((l) => l.trim())
            .filter(Boolean),
        }),
      });
      if (!res.ok) {
        setError(t('errorSave'));
        return;
      }
      setSaved(true);
    } catch {
      setError(t('errorSave'));
    } finally {
      setSaving(false);
    }
  }

  const tabs: Array<{ n: 1 | 2 | 3; label: string }> = [
    { n: 1, label: t('step1Tab') },
    { n: 2, label: t('step2Tab') },
    { n: 3, label: t('step3Tab') },
  ];
  const primaryBtn =
    'w-full min-h-12 rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 inline-flex items-center justify-center gap-2 disabled:opacity-60';
  const secondaryBtn =
    'w-full min-h-12 rounded-lg border border-border bg-surface-white px-4 py-3 text-sm font-semibold text-foreground inline-flex items-center justify-center gap-2';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-xs font-semibold text-muted-foreground tabular-nums"
          aria-live="polite"
        >
          {t('stepOf', { step })}
        </span>
      </div>

      <nav
        aria-label={t('stepsAria')}
        className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-surface-white p-1.5"
      >
        {tabs.map((tab) => (
          <button
            key={tab.n}
            type="button"
            onClick={() => goTo(tab.n)}
            aria-current={step === tab.n ? 'step' : undefined}
            className={cn(
              'rounded-lg px-2 py-2 text-center text-xs font-semibold',
              step === tab.n ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
            )}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {fieldErrors.length > 0 ? (
        <ul
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive list-disc ps-6"
        >
          {fieldErrors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}

      {step === 1 ? (
        <section className="flex flex-col gap-4">
          <div>
            <h1 className="font-heading text-2xl font-bold text-primary text-balance">
              {t('personalTitle')}
            </h1>
            <p className="text-sm text-muted-foreground text-pretty">{t('personalDesc')}</p>
          </div>

          <div className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium">{t('fullName')}</span>
              <input className={FIELD} value={fullName} disabled readOnly />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium">{t('mobile')}</span>
              <input
                className={cn(FIELD, 'font-mono tabular-nums')}
                value={mobileNumber}
                disabled
                readOnly
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">{t('primaryCity')}</span>
                <input
                  className={FIELD}
                  value={city}
                  readOnly
                  maxLength={80}
                  required
                  data-testid="profile-city"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">{t('experienceYears')}</span>
                <input
                  className={cn(FIELD, 'tabular-nums')}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={60}
                  value={years}
                  onChange={(e) => setYears(e.target.value)}
                  required
                  data-testid="profile-years"
                />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium">{t('localities')}</span>
              <input
                className={FIELD}
                value={localities}
                onChange={(e) => setLocalities(e.target.value)}
                placeholder={t('localitiesPlaceholder')}
                data-testid="profile-localities"
              />
              <span className="text-xs text-muted-foreground">{t('localitiesHint')}</span>
            </label>

            <fieldset className="flex flex-col gap-1.5">
              <legend className="text-xs font-medium">{t('languages')}</legend>
              <div className="flex flex-wrap gap-2">
                {SUPPORTED_LOCALES.map((code) => {
                  const on = languages.includes(code);
                  return (
                    <button
                      key={code}
                      type="button"
                      aria-pressed={on}
                      data-testid={`profile-lang-${code}`}
                      onClick={() => toggle(languages, setLanguages, code)}
                      className={cn(
                        'rounded-full px-3 py-1 text-xs font-medium border',
                        on
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground border-border'
                      )}
                    >
                      {LOCALE_METADATA[code as AppLocale].nativeName}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </div>

          <button
            type="button"
            onClick={() => goTo(2)}
            className={primaryBtn}
            data-testid="wizard-continue-kyc"
          >
            <span>{t('continueKyc')}</span>
            <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          </button>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="flex flex-col gap-4">
          <div>
            <h1 className="font-heading text-2xl font-bold text-primary text-balance">
              {t('kycTitle')}
            </h1>
            <p className="text-sm text-muted-foreground text-pretty">{t('kycDesc')}</p>
          </div>
          <DriverKycPanel initialDocuments={initialDocuments} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => goTo(1)} className={secondaryBtn}>
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              <span>{t('back')}</span>
            </button>
            <button type="button" onClick={() => goTo(3)} className={primaryBtn}>
              <span>{t('nextVehicles')}</span>
            </button>
          </div>
        </section>
      ) : null}

      {step === 3 ? (
        <section className="flex flex-col gap-4">
          <div>
            <h1 className="font-heading text-2xl font-bold text-primary text-balance">
              {t('vehiclesTitle')}
            </h1>
            <p className="text-sm text-muted-foreground text-pretty">{t('vehiclesDesc')}</p>
          </div>

          <fieldset className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-2">
            <legend className="sr-only">{t('vehiclesTitle')}</legend>
            {TRANSMISSIONS.map((tr: Transmission) => {
              const on = transmissions.includes(tr);
              return (
                <label
                  key={tr}
                  className={cn(
                    'rounded-lg bg-background p-3 flex items-center justify-between gap-3 cursor-pointer',
                    on ? 'border-2 border-primary' : 'border border-border'
                  )}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-primary">
                      {tr === 'MANUAL' ? t('manualTitle') : t('autoTitle')}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {tr === 'MANUAL' ? t('manualDesc') : t('autoDesc')}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggle(transmissions, setTransmissions, tr)}
                    data-testid={`profile-trans-${tr}`}
                    className="h-5 w-5 shrink-0 accent-[#102746]"
                  />
                </label>
              );
            })}
          </fieldset>

          <p className="text-xs text-muted-foreground">{t('visibilityNote')}</p>

          {error ? (
            <p
              role="alert"
              className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
          {saved ? (
            <div
              role="status"
              className="rounded-lg bg-[#bfffd9] px-3 py-3 text-sm text-[#003822] flex items-start gap-2"
            >
              <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">{t('saved')}</p>
                <Link href="/driver" className="underline">
                  {t('goDashboard')}
                </Link>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => goTo(2)} className={secondaryBtn}>
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              <span>{t('back')}</span>
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className={primaryBtn}
              data-testid="profile-save"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              <span>{saving ? t('saving') : t('save')}</span>
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

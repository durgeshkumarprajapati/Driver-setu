'use client';

import { SERVICE_AREA } from '@/config/service-area';
import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { TermsConsent } from '@/modules/identity/presentation/terms-consent';

export function DriverAuthForm({ defaultTab = 'signin' }: { defaultTab?: 'signin' | 'register' }) {
  const t = useTranslations('auth');
  const tLegal = useTranslations('legal');
  const locale = useLocale();
  const router = useRouter();

  const [tab, setTab] = useState<'signin' | 'register'>(defaultTab);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const primaryCity = SERVICE_AREA.city;
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/auth/login/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password, portal: 'DRIVER' }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(data?.error?.message ?? t('genericError'));
        return;
      }
      router.push('/driver');
      router.refresh();
    } catch {
      setErrorMsg(t('genericError'));
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    if (!acceptedTerms) {
      setErrorMsg(tLegal('mustAgree'));
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/auth/register/driver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          mobileNumber,
          email: email || undefined,
          password,
          preferredLocale: locale,
          primaryCity: primaryCity || undefined,
          acceptedTerms,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(data?.error?.message ?? t('genericError'));
        return;
      }
      router.push('/driver');
      router.refresh();
    } catch {
      setErrorMsg(t('genericError'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-1 mb-3">
          <button
            type="button"
            onClick={() => {
              setTab('signin');
              setErrorMsg(null);
            }}
            className={`rounded-md py-2 text-sm font-semibold transition-colors ${
              tab === 'signin'
                ? 'bg-surface-white text-primary shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('signIn')}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setErrorMsg(null);
            }}
            className={`rounded-md py-2 text-sm font-semibold transition-colors ${
              tab === 'register'
                ? 'bg-surface-white text-primary shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('createAccount')}
          </button>
        </div>

        <CardTitle>{tab === 'signin' ? t('welcomeBack') : t('createAccount')}</CardTitle>
        <CardDescription>{t('driverSubtitle')}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive-container px-3 py-2 text-sm text-[#68000b]"
          >
            {errorMsg}
          </div>
        ) : null}

        {tab === 'signin' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="driver-identifier" className="text-sm font-medium text-foreground">
                {t('emailLabel')} / {t('mobileLabel')}
              </label>
              <Input
                id="driver-identifier"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="driver-password" className="text-sm font-medium text-foreground">
                  {t('passwordLabel')}
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {t('forgotPassword')}
                </Link>
              </div>
              <div className="relative">
                <Input
                  id="driver-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="pe-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                  className="absolute inset-y-0 end-0 flex items-center px-3 text-muted-grey hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>{loading ? t('submitting') : t('signInButton')}</span>
            </Button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="driver-reg-name" className="text-sm font-medium text-foreground">
                {t('fullNameLabel')}
              </label>
              <Input
                id="driver-reg-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="driver-reg-mobile" className="text-sm font-medium text-foreground">
                {t('mobileLabel')}
              </label>
              <Input
                id="driver-reg-mobile"
                type="tel"
                dir="ltr"
                placeholder="+919876543210"
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="driver-reg-city" className="text-sm font-medium text-foreground">
                {t('cityLabel')}
              </label>
              <Input id="driver-reg-city" value={primaryCity} readOnly />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="driver-reg-email" className="text-sm font-medium text-foreground">
                {t('emailLabel')}
              </label>
              <Input
                id="driver-reg-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="driver-reg-password" className="text-sm font-medium text-foreground">
                {t('passwordLabel')}
              </label>
              <Input
                id="driver-reg-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
              />
            </div>

            <TermsConsent checked={acceptedTerms} onChange={setAcceptedTerms} />

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>{loading ? t('submitting') : t('registerButton')}</span>
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

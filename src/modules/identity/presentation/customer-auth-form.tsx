'use client';

import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { TermsConsent } from '@/modules/identity/presentation/terms-consent';

type AuthTab = 'signin' | 'register';
type LoginMethod = 'otp' | 'password';

export function CustomerAuthForm() {
  const t = useTranslations('auth');
  const tLegal = useTranslations('legal');
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const oauthErrorParam = searchParams.get('oauthError');

  const [tab, setTab] = useState<AuthTab>('signin');
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('password');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(() => {
    if (oauthErrorParam === 'cancelled') return t('oauthCancelled');
    if (oauthErrorParam === 'account_exists_link_required') return t('oauthAccountExists');
    if (oauthErrorParam === 'failed') return t('oauthFailed');
    return null;
  });
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [otpSent, setOtpSent] = useState(false);

  // Form states
  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');

  async function handlePasswordLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const res = await fetch('/api/auth/login/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password, portal: 'CUSTOMER' }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(data?.error?.message ?? t('genericError'));
        return;
      }
      router.push('/customer');
      router.refresh();
    } catch {
      setErrorMsg(t('genericError'));
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const res = await fetch('/api/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileNumber, purpose: 'LOGIN', locale }),
      });
      const data = (await res.json().catch(() => null)) as {
        message?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setErrorMsg(data?.error?.message ?? t('genericError'));
        return;
      }
      setOtpSent(true);
      setInfoMsg(t('otpSentSuccess'));
    } catch {
      setErrorMsg(t('genericError'));
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mobileNumber,
          code: otpCode,
          purpose: 'LOGIN',
          portal: 'CUSTOMER',
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(data?.error?.message ?? t('genericError'));
        return;
      }
      router.push('/customer');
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
      const res = await fetch('/api/auth/register/customer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          mobileNumber,
          email: email || undefined,
          password,
          preferredLocale: locale,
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
      router.push('/customer');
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
        <CardDescription>{t('customerSubtitle')}</CardDescription>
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

        {infoMsg ? (
          <div
            role="status"
            className="rounded-lg border border-success/30 bg-success-container px-3 py-2 text-sm text-[#003822]"
          >
            {infoMsg}
          </div>
        ) : null}

        {tab === 'signin' ? (
          <div className="space-y-4">
            <div className="flex gap-2 border-b border-border pb-3">
              <Button
                type="button"
                variant={loginMethod === 'password' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setLoginMethod('password')}
              >
                {t('emailPasswordTab')}
              </Button>
              <Button
                type="button"
                variant={loginMethod === 'otp' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setLoginMethod('otp')}
              >
                {t('mobileOtpTab')}
              </Button>
            </div>

            {loginMethod === 'password' ? (
              <form onSubmit={handlePasswordLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="customer-identifier"
                    className="text-sm font-medium text-foreground"
                  >
                    {t('emailLabel')} / {t('mobileLabel')}
                  </label>
                  <Input
                    id="customer-identifier"
                    name="identifier"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    required
                    autoComplete="username"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="customer-password"
                      className="text-sm font-medium text-foreground"
                    >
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
                      id="customer-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      autoComplete="current-password"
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
              <form onSubmit={otpSent ? handleVerifyOtp : handleRequestOtp} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="customer-otp-mobile"
                    className="text-sm font-medium text-foreground"
                  >
                    {t('mobileLabel')}
                  </label>
                  <Input
                    id="customer-otp-mobile"
                    name="mobileNumber"
                    type="tel"
                    dir="ltr"
                    placeholder="+919876543210"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    required
                  />
                  <p className="text-xs text-muted-foreground">{t('mobileHint')}</p>
                </div>

                {otpSent ? (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="customer-otp-code"
                      className="text-sm font-medium text-foreground"
                    >
                      {t('otpLabel')}
                    </label>
                    <Input
                      id="customer-otp-code"
                      name="code"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      required
                      className="font-mono tabular-nums tracking-widest"
                    />
                  </div>
                ) : null}

                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  <span>{otpSent ? t('verifyOtp') : t('sendOtp')}</span>
                </Button>
              </form>
            )}
          </div>
        ) : (
          <form onSubmit={handleRegister} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="reg-fullname" className="text-sm font-medium text-foreground">
                {t('fullNameLabel')}
              </label>
              <Input
                id="reg-fullname"
                name="fullName"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-mobile" className="text-sm font-medium text-foreground">
                {t('mobileLabel')}
              </label>
              <Input
                id="reg-mobile"
                name="mobileNumber"
                type="tel"
                dir="ltr"
                placeholder="+919876543210"
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-email" className="text-sm font-medium text-foreground">
                {t('emailLabel')}
              </label>
              <Input
                id="reg-email"
                name="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-password" className="text-sm font-medium text-foreground">
                {t('passwordLabel')}
              </label>
              <div className="relative">
                <Input
                  id="reg-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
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

            <TermsConsent checked={acceptedTerms} onChange={setAcceptedTerms} />

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>{loading ? t('submitting') : t('registerButton')}</span>
            </Button>
          </form>
        )}

        <div className="relative py-2">
          <div className="absolute inset-0 flex items-center" aria-hidden="true">
            <span className="w-full border-t border-border" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-card px-2 text-muted-foreground">{t('orContinueWith')}</span>
          </div>
        </div>

        <Button asChild variant="outline" className="w-full" data-testid="google-signin-btn">
          <a
            href={`/api/auth/google?locale=${encodeURIComponent(locale)}`}
            onClick={() => setOauthLoading(true)}
          >
            {oauthLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            )}
            <span>{oauthLoading ? t('oauthRedirecting') : t('continueWithGoogle')}</span>
          </a>
        </Button>
      </CardContent>
    </Card>
  );
}

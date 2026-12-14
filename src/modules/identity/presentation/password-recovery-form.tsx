'use client';

import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export function ForgotPasswordForm() {
  const t = useTranslations('auth');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const res = await fetch('/api/auth/password/forgot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        setErrorMsg(t('genericError'));
        return;
      }
      setStatusMsg(t('resetRequestedSuccess'));
    } catch {
      setErrorMsg(t('genericError'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('forgotPasswordTitle')}</CardTitle>
        <CardDescription>{t('forgotPasswordSubtitle')}</CardDescription>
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
        {statusMsg ? (
          <div
            role="status"
            className="rounded-lg border border-success/30 bg-success-container px-3 py-2 text-sm text-[#003822]"
          >
            {statusMsg}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="forgot-email" className="text-sm font-medium text-foreground">
              {t('emailLabel')}
            </label>
            <Input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>{t('sendResetLink')}</span>
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function ResetPasswordForm({ initialToken = '' }: { initialToken?: string }) {
  const t = useTranslations('auth');
  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const res = await fetch('/api/auth/password/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(data?.error?.message ?? t('genericError'));
        return;
      }
      setStatusMsg(t('resetCompletedSuccess'));
    } catch {
      setErrorMsg(t('genericError'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('resetPasswordTitle')}</CardTitle>
        <CardDescription>{t('resetPasswordSubtitle')}</CardDescription>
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
        {statusMsg ? (
          <div
            role="status"
            className="rounded-lg border border-success/30 bg-success-container px-3 py-2 text-sm text-[#003822]"
          >
            {statusMsg}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="reset-token" className="text-sm font-medium text-foreground">
              {t('tokenLabel')}
            </label>
            <Input
              id="reset-token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="reset-new-pwd" className="text-sm font-medium text-foreground">
              {t('newPasswordLabel')}
            </label>
            <Input
              id="reset-new-pwd"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>{t('resetPasswordSubmit')}</span>
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

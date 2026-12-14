'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type Status = 'working' | 'success' | 'failed';

export function VerifyEmailCard({ token }: { token: string }) {
  const t = useTranslations('auth');
  const [status, setStatus] = useState<Status>(token ? 'working' : 'failed');

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetch('/api/auth/email/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then((res) => {
        if (!cancelled) setStatus(res.ok ? 'success' : 'failed');
      })
      .catch(() => {
        if (!cancelled) setStatus('failed');
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('verifyEmailTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4" data-testid="verify-email-card">
        {status === 'working' ? (
          <p className="flex items-center gap-2 text-sm" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {t('verifyEmailWorking')}
          </p>
        ) : null}
        {status === 'success' ? (
          <p
            role="status"
            className="rounded-lg border border-success/30 bg-success-container px-3 py-2 text-sm text-[#003822]"
          >
            {t('verifyEmailSuccess')}
          </p>
        ) : null}
        {status === 'failed' ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive-container px-3 py-2 text-sm text-[#68000b]"
          >
            {t('verifyEmailFailed')}
          </p>
        ) : null}
        <Link href="/login" className="text-sm font-semibold text-primary underline">
          {t('verifyEmailGoLogin')}
        </Link>
      </CardContent>
    </Card>
  );
}

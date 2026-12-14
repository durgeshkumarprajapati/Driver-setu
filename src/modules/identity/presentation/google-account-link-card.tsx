'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function GoogleAccountLinkCard({
  initialLinked,
  initialProviderEmail,
  linkedSuccessParam,
}: {
  initialLinked: boolean;
  initialProviderEmail: string | null;
  linkedSuccessParam?: boolean;
}) {
  const t = useTranslations('auth');
  const locale = useLocale();

  const [linked, setLinked] = useState(initialLinked);
  const [providerEmail, setProviderEmail] = useState(initialProviderEmail);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleLink() {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/auth/google/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale }),
      });
      const data = (await res.json().catch(() => null)) as {
        authorizationUrl?: string;
        error?: { message?: string };
      } | null;

      if (!res.ok || !data?.authorizationUrl) {
        setErrorMsg(data?.error?.message ?? t('oauthFailed'));
        setBusy(false);
        return;
      }

      window.location.assign(data.authorizationUrl);
    } catch {
      setErrorMsg(t('oauthFailed'));
      setBusy(false);
    }
  }

  async function handleUnlink() {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/auth/google/link', { method: 'DELETE' });
      const data = (await res.json().catch(() => null)) as {
        unlinked?: boolean;
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        setErrorMsg(data?.error?.message ?? t('oauthFailed'));
        return;
      }

      setLinked(false);
      setProviderEmail(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
        <CardTitle className="text-base">{t('googleAccountTitle')}</CardTitle>
        <Badge variant={linked ? 'success' : 'outline'}>
          {linked ? t('googleLinkedAs') : t('googleNotLinked')}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        {linkedSuccessParam ? (
          <div
            role="status"
            className="rounded-lg border border-success/30 bg-success-container px-3 py-2 text-sm text-[#003822]"
          >
            {t('googleLinkedSuccess')}
          </div>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive-container px-3 py-2 text-sm text-[#68000b]"
          >
            {errorMsg}
          </div>
        ) : null}

        {linked && providerEmail ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{providerEmail}</p>
            <Button variant="outline" size="sm" disabled={busy} onClick={handleUnlink}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>{t('unlinkGoogle')}</span>
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={handleLink}
            data-testid="link-google-btn"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>{t('linkGoogle')}</span>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

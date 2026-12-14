'use client';

import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { clearPwaCachesOnLogout } from '@/components/pwa/pwa-manager';
import { Button } from '@/components/ui/button';

export function PortalLogoutButtons({
  loginPath = '/login',
  tone = 'default',
}: {
  loginPath?: string;
  /** `onDark` renders compact ghost buttons for use on the navy sidebar. */
  tone?: 'default' | 'onDark';
}) {
  const dark = tone === 'onDark';
  const darkClass =
    'justify-start text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground';
  const t = useTranslations('portal');
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function handleLogout(allDevices: boolean) {
    setBusy(true);
    try {
      await fetch(allDevices ? '/api/auth/logout-all' : '/api/auth/logout', {
        method: 'POST',
      });
      await clearPwaCachesOnLogout();
      router.push(loginPath);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={dark ? 'flex flex-col gap-1' : 'flex flex-wrap items-center gap-3'}>
      <Button
        variant={dark ? 'ghost' : 'outline'}
        size="sm"
        className={dark ? darkClass : undefined}
        onClick={() => handleLogout(false)}
        disabled={busy}
      >
        <LogOut className="h-4 w-4" aria-hidden="true" />
        <span>{t('logout')}</span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className={dark ? darkClass : undefined}
        onClick={() => handleLogout(true)}
        disabled={busy}
      >
        <span>{t('logoutAll')}</span>
      </Button>
    </div>
  );
}

'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';

export function SiteHeaderAuthActions({
  initialPortalHref = null,
}: {
  initialPortalHref?: string | null;
}) {
  const tNav = useTranslations('nav');
  const tLanding = useTranslations('landing');

  if (initialPortalHref) {
    const label =
      initialPortalHref === '/driver'
        ? tNav('driverPortal')
        : initialPortalHref === '/admin'
          ? tNav('adminConsole')
          : tNav('customerPortal');

    return (
      <Button asChild size="sm" className="hidden sm:inline-flex">
        <Link href={initialPortalHref}>{label}</Link>
      </Button>
    );
  }

  return (
    <>
      <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
        <Link href="/login">{tLanding('navLogin')}</Link>
      </Button>
      <Button asChild size="sm" className="hidden sm:inline-flex">
        <Link href="/drivers">{tLanding('navGetStarted')}</Link>
      </Button>
    </>
  );
}

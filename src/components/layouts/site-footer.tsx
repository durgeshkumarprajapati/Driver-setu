import { ShieldCheck } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { cn } from '@/shared/utils/cn';

export type FooterAudience = 'public' | 'customer' | 'driver' | 'admin';

/**
 * Branded footer card used on the landing page and inside every portal shell. Large logo and
 * wordmark on Midnight Navy with a Champagne Gold accent; quick links depend on who is signed in
 * so nobody is shown a route they cannot open. All text reuses existing translations.
 */
export async function SiteFooter({
  audience = 'public',
  className,
}: {
  audience?: FooterAudience;
  className?: string;
}) {
  const [tBrand, tNav, t, tHelp, tLegal] = await Promise.all([
    getTranslations('brand'),
    getTranslations('nav'),
    getTranslations('landing'),
    getTranslations('help'),
    getTranslations('legal'),
  ]);

  const quick: Array<{ href: string; label: string }> =
    audience === 'customer'
      ? [
          { href: '/drivers', label: t('footerHourly') },
          { href: '/calculator', label: t('footerCalc') },
          { href: '/customer/notifications', label: t('footerNotifications') },
          { href: '/customer/help', label: tHelp('navHelp') },
        ]
      : audience === 'driver'
        ? [
            { href: '/driver', label: tNav('driverPortal') },
            { href: '/calculator', label: t('footerCalc') },
            { href: '/driver/notifications', label: t('footerNotifications') },
            { href: '/driver/help', label: tHelp('navHelp') },
          ]
        : audience === 'admin'
          ? [
              { href: '/admin', label: tNav('adminConsole') },
              { href: '/calculator', label: t('footerCalc') },
            ]
          : [
              { href: '/drivers', label: t('footerHourly') },
              { href: '/calculator', label: t('footerCalc') },
              { href: '/customer/notifications', label: t('footerNotifications') },
            ];

  const portals: Array<{ href: string; label: string }> =
    audience === 'public'
      ? [
          { href: '/customer', label: tNav('customerPortal') },
          { href: '/driver', label: tNav('driverPortal') },
          { href: '/admin', label: tNav('adminConsole') },
        ]
      : [];

  const linkClass = 'hover:text-accent hover:underline underline-offset-4 transition-colors';

  return (
    <footer className={cn('px-3 pb-24 pt-8 sm:px-6 lg:px-8 lg:pb-8', className)}>
      <div className="relative mx-auto max-w-7xl overflow-hidden rounded-3xl bg-primary text-primary-foreground shadow-xl ring-1 ring-accent/30">
        {/* decorative gold glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -end-24 h-72 w-72 rounded-full bg-accent/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -start-16 h-64 w-64 rounded-full bg-accent/10 blur-3xl"
        />

        <div className="relative grid gap-10 p-6 sm:p-10 lg:grid-cols-[1.4fr_1fr_1fr]">
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icons/driversetu_pwa_icon_svg.svg"
                alt=""
                width={72}
                height={72}
                className="h-16 w-16 sm:h-[72px] sm:w-[72px] shrink-0 rounded-2xl border border-accent/40 shadow-lg"
              />
              <span className="font-heading text-4xl sm:text-5xl font-extrabold tracking-tight">
                {tBrand('name')}
              </span>
            </div>
            <p className="font-heading text-lg sm:text-xl font-semibold text-accent">
              {tBrand('tagline')}
            </p>
            <span className="inline-flex items-center gap-2 rounded-full border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {t('footerPayments')}
            </span>
          </div>

          <div className="space-y-5 text-sm">
            {portals.length > 0 ? (
              <div className="space-y-2">
                <p className="font-heading font-bold text-accent uppercase tracking-wider text-xs">
                  {t('footerPortals')}
                </p>
                <ul className="space-y-2 text-primary-foreground/85">
                  {portals.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className={linkClass}>
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="space-y-2">
              <p className="font-heading font-bold text-accent uppercase tracking-wider text-xs">
                {t('footerServices')}
              </p>
              <ul className="space-y-2 text-primary-foreground/85">
                {quick.map((l) => (
                  <li key={l.href + l.label}>
                    <Link href={l.href} className={linkClass}>
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="space-y-2 text-sm">
            <p className="font-heading font-bold text-accent uppercase tracking-wider text-xs">
              {t('footerLegal')}
            </p>
            <ul className="space-y-2 text-primary-foreground/85">
              <li>
                <Link href="/legal/terms" className={linkClass}>
                  {tLegal('termsTitle')}
                </Link>
              </li>
              <li>
                <Link href="/legal/privacy" className={linkClass}>
                  {tLegal('privacyTitle')}
                </Link>
              </li>
              <li>
                <Link href="/legal/cancellation" className={linkClass}>
                  {tLegal('cancellationTitle')}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="relative border-t border-primary-foreground/15 bg-black/10">
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 text-xs text-primary-foreground/75 sm:px-10">
            <span>{t('footerCopyright')}</span>
            <span className="font-semibold text-accent">{t('footerMadeInIndia')}</span>
          </div>
        </div>
      </div>
    </footer>
  );
}

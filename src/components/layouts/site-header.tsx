import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { LocaleSwitcher } from './locale-switcher';
import { SiteHeaderAuthActions } from './site-header-auth-actions';

export function SiteHeader({ portalHref = null }: { portalHref?: string | null } = {}) {
  const tBrand = useTranslations('brand');
  const tNav = useTranslations('nav');
  const tDisc = useTranslations('discovery');
  const tCalc = useTranslations('calculator');
  const tLanding = useTranslations('landing');

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface-white">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="flex items-center gap-2.5 font-heading text-xl font-bold tracking-tight text-primary shrink-0"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icons/driversetu_pwa_icon_svg.svg"
            alt=""
            width={36}
            height={36}
            className="h-9 w-9 rounded-lg shrink-0"
          />
          <span>{tBrand('name')}</span>
        </Link>

        <nav
          aria-label="Primary"
          className="hidden lg:flex items-center gap-5 text-sm font-medium text-foreground"
        >
          <Link href="/" className="hover:text-primary transition-colors">
            {tNav('home')}
          </Link>
          <Link href="/#how-it-works" className="hover:text-primary transition-colors">
            {tLanding('navHowItWorks')}
          </Link>
          <Link href="/drivers" className="hover:text-primary transition-colors">
            {tDisc('navFindDrivers')}
          </Link>
          <Link href="/driver/login" className="hover:text-primary transition-colors">
            {tLanding('navBecomeDriver')}
          </Link>
          <Link href="/calculator" className="hover:text-primary transition-colors">
            {tCalc('navCalculator')}
          </Link>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <LocaleSwitcher />
          <SiteHeaderAuthActions initialPortalHref={portalHref} />
        </div>
      </div>
    </header>
  );
}

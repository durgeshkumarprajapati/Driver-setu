import type { ReactNode } from 'react';
import { ArrowLeft, ShieldCheck, ShieldAlert, UserCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { LocaleSwitcher } from '@/components/layouts/locale-switcher';
import { Badge } from '@/components/ui/badge';

interface AuthShellProps {
  portalBadge: string;
  children: ReactNode;
}

export function AuthShell({ portalBadge, children }: AuthShellProps) {
  const tBrand = useTranslations('brand');
  const tAuth = useTranslations('auth');

  return (
    <div className="min-h-screen bg-background flex flex-col lg:flex-row">
      {/* Left Brand Panel — Midnight Navy (Stitch Reference) */}
      <aside className="bg-primary text-primary-foreground lg:w-5/12 xl:w-[44%] flex flex-col justify-between p-6 sm:p-10 lg:p-12">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-primary-foreground/80 hover:text-accent transition-colors"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            <span>{tAuth('backToHome')}</span>
          </Link>
          <div className="lg:hidden">
            <LocaleSwitcher />
          </div>
        </div>

        <div className="my-8 lg:my-0 space-y-6">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-primary">
              <ShieldCheck className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <p className="font-heading text-2xl font-bold tracking-tight">{tBrand('name')}</p>
              <Badge variant="gold" className="mt-1">
                {portalBadge}
              </Badge>
            </div>
          </div>

          <h2 className="font-heading text-2xl sm:text-3xl font-bold leading-tight text-primary-foreground">
            {tBrand('tagline')}
          </h2>

          <div className="space-y-4 pt-2">
            <div className="flex items-start gap-3">
              <ShieldAlert className="h-5 w-5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-primary-foreground">
                  {tAuth('featureOtpTitle')}
                </p>
                <p className="text-xs text-primary-foreground/75">{tAuth('featureOtpDesc')}</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <UserCheck className="h-5 w-5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-primary-foreground">
                  {tAuth('featureVerifiedTitle')}
                </p>
                <p className="text-xs text-primary-foreground/75">{tAuth('featureVerifiedDesc')}</p>
              </div>
            </div>
          </div>
        </div>

        <p className="text-xs text-primary-foreground/65">{tBrand('badge')}</p>
      </aside>

      {/* Right Form Panel */}
      <main className="flex-1 flex flex-col p-6 sm:p-10 lg:p-12">
        <div className="hidden lg:flex justify-end mb-6">
          <LocaleSwitcher />
        </div>
        <div className="flex-1 flex items-center justify-center">
          <div className="w-full max-w-md">{children}</div>
        </div>
      </main>
    </div>
  );
}

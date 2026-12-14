import { ArrowLeft } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { cn } from '@/shared/utils/cn';

/** Stitch driver sub-page top bar: back arrow + title on the left, optional chip on the right. */
export function DriverBackHeader({
  title,
  trailing,
}: {
  title: string;
  trailing?: React.ReactNode;
}) {
  return (
    <>
      <Link
        href="/driver"
        className="inline-flex items-center gap-1.5 text-sm font-semibold min-w-0"
      >
        <ArrowLeft className="h-5 w-5 shrink-0 rtl:rotate-180" aria-hidden="true" />
        <span className="truncate">{title}</span>
      </Link>
      {trailing}
    </>
  );
}

/** Partner chip shown in the header (derived from the internal driver profile id; display only). */
export function PartnerChip({ profileId }: { profileId: string }) {
  return (
    <span className="shrink-0 rounded-full bg-accent/25 px-2.5 py-1 text-xs font-medium text-accent tabular-nums">
      DRV-{profileId.slice(-6).toUpperCase()}
    </span>
  );
}

/** Earnings | KYC Documents switcher; two real routes, so each section is linkable and back-button friendly. */
export async function DriverSectionTabs({ active }: { active: 'earnings' | 'kyc' }) {
  const t = await getTranslations('driverDash');
  const base = 'rounded-lg py-2.5 text-center text-sm font-semibold';
  return (
    <nav
      aria-label={t('sectionsAria')}
      className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface-white p-1"
    >
      <Link
        href="/driver/earnings"
        aria-current={active === 'earnings' ? 'page' : undefined}
        className={cn(
          base,
          active === 'earnings' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
        )}
      >
        {t('sectionEarnings')}
      </Link>
      <Link
        href="/driver/kyc"
        aria-current={active === 'kyc' ? 'page' : undefined}
        className={cn(
          base,
          active === 'kyc' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
        )}
      >
        {t('sectionKyc')}
      </Link>
    </nav>
  );
}

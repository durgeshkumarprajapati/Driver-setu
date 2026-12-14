import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { listDriverKycDocuments } from '@/modules/driver';
import { DriverKycPanel } from '@/modules/driver/presentation/driver-kyc-panel';
import {
  DriverBackHeader,
  DriverSectionTabs,
  PartnerChip,
} from '@/modules/driver/presentation/driver-page-chrome';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { prisma } from '@/shared/database/prisma';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function DriverKycPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/driver/login', locale });
  }

  const tPortal = await getTranslations('portal');
  const tDash = await getTranslations('driverDash');

  if (!session!.roles.includes('DRIVER')) {
    return (
      <div className="min-h-screen flex flex-col">
        <SiteHeader />
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12">
          <ErrorState
            title={tPortal('unauthorizedTitle')}
            description={tPortal('unauthorizedDesc')}
          />
        </main>
      </div>
    );
  }

  const [documents, profile] = await Promise.all([
    listDriverKycDocuments(session!.userId),
    prisma.driverProfile.findUnique({ where: { userId: session!.userId }, select: { id: true } }),
  ]);

  return (
    <DriverShell
      active="kyc"
      header={
        <DriverBackHeader
          title={tDash('earningsKycTitle')}
          trailing={profile ? <PartnerChip profileId={profile.id} /> : null}
        />
      }
    >
      <DriverSectionTabs active="kyc" />
      <DriverKycPanel initialDocuments={documents} />
    </DriverShell>
  );
}

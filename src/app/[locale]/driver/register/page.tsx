import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getCurrentSession } from '@/modules/identity';
import { getDriverProfileDetails, listDriverKycDocuments } from '@/modules/driver';
import { DriverBackHeader, PartnerChip } from '@/modules/driver/presentation/driver-page-chrome';
import { DriverProfileWizard } from '@/modules/driver/presentation/driver-profile-wizard';
import { DriverShell } from '@/modules/driver/presentation/driver-shell';
import { prisma } from '@/shared/database/prisma';
import { SiteHeader } from '@/components/layouts/site-header';
import { ErrorState } from '@/components/common/error-state';

export const dynamic = 'force-dynamic';

export default async function DriverRegisterPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await getCurrentSession();
  if (!session) {
    redirect({ href: '/driver/login', locale });
  }

  const [tPortal, tReg] = await Promise.all([
    getTranslations('portal'),
    getTranslations('driverReg'),
  ]);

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

  const [profile, documents, row] = await Promise.all([
    getDriverProfileDetails(session!.userId),
    listDriverKycDocuments(session!.userId),
    prisma.driverProfile.findUnique({ where: { userId: session!.userId }, select: { id: true } }),
  ]);

  return (
    <DriverShell
      active="profile"
      header={
        <DriverBackHeader
          title={tReg('headerTitle')}
          trailing={row ? <PartnerChip profileId={row.id} /> : null}
        />
      }
    >
      <DriverProfileWizard
        fullName={session!.fullName}
        mobileNumber={session!.mobileNumber ?? session!.email ?? ''}
        initialProfile={profile}
        initialDocuments={documents}
      />
    </DriverShell>
  );
}

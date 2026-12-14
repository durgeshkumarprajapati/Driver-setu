import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AuthShell } from '@/modules/identity/presentation/auth-shell';
import { VerifyEmailCard } from '@/modules/identity/presentation/verify-email-card';

export default async function VerifyEmailPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { locale } = await params;
  const { token } = await searchParams;
  setRequestLocale(locale);
  const tAuth = await getTranslations('auth');

  return (
    <AuthShell portalBadge={tAuth('verifyEmailTitle')}>
      <VerifyEmailCard token={token ?? ''} />
    </AuthShell>
  );
}

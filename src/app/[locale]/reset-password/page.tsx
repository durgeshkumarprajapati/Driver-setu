import { setRequestLocale } from 'next-intl/server';
import { getTranslations } from 'next-intl/server';
import { AuthShell } from '@/modules/identity/presentation/auth-shell';
import { ResetPasswordForm } from '@/modules/identity/presentation/password-recovery-form';

export default async function ResetPasswordPage({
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
    <AuthShell portalBadge={tAuth('resetPasswordTitle')}>
      <ResetPasswordForm initialToken={token ?? ''} />
    </AuthShell>
  );
}

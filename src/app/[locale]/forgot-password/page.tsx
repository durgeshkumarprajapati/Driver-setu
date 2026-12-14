import { use } from 'react';
import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { AuthShell } from '@/modules/identity/presentation/auth-shell';
import { ForgotPasswordForm } from '@/modules/identity/presentation/password-recovery-form';

export default function ForgotPasswordPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const tAuth = useTranslations('auth');

  return (
    <AuthShell portalBadge={tAuth('forgotPasswordTitle')}>
      <ForgotPasswordForm />
    </AuthShell>
  );
}

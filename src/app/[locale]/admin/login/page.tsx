import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirectAuthenticatedToDashboard } from '@/modules/identity';
import { AuthShell } from '@/modules/identity/presentation/auth-shell';
import { AdminLoginForm } from '@/modules/identity/presentation/admin-login-form';

export const dynamic = 'force-dynamic';

export default async function AdminLoginPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await redirectAuthenticatedToDashboard(locale);
  const tNav = await getTranslations('nav');

  return (
    <AuthShell portalBadge={tNav('adminConsole')}>
      <AdminLoginForm />
    </AuthShell>
  );
}

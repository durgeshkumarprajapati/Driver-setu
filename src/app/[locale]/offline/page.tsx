import { WifiOff } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { SiteHeader } from '@/components/layouts/site-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default async function OfflineFallbackPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('pwa');

  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-16">
        <Card>
          <CardHeader className="text-center space-y-2">
            <WifiOff className="mx-auto h-10 w-10 text-primary" aria-hidden="true" />
            <CardTitle>{t('offlineTitle')}</CardTitle>
            <CardDescription>{t('offlineDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-center">
            <p className="text-xs text-muted-foreground">{t('offlineSecurityNotice')}</p>
            <Button asChild>
              <Link href="/">{t('retryHome')}</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

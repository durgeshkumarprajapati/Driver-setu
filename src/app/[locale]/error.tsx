'use client';

import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function LocaleError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('errors');

  // The error object is intentionally not rendered: it may contain internal details.
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-16">
      <Card role="alert">
        <CardHeader className="text-center space-y-2">
          <TriangleAlert className="mx-auto h-10 w-10 text-destructive" aria-hidden="true" />
          <CardTitle>{t('errorTitle')}</CardTitle>
          <CardDescription>{t('errorDescription')}</CardDescription>
          {error.digest ? (
            <p className="text-xs text-muted-foreground tabular-nums" data-testid="error-digest">
              Ref: {error.digest}
            </p>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-wrap justify-center gap-3">
          <Button onClick={() => reset()}>{t('retry')}</Button>
          <Button asChild variant="outline">
            <Link href="/">{t('backHome')}</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}

import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Inter, Manrope, Red_Hat_Mono } from 'next/font/google';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider, hasLocale } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { getLocaleDirection, type AppLocale } from '@/config/locales';
import { Toaster } from '@/components/ui/toaster';
import { PwaManager } from '@/components/pwa/pwa-manager';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const manrope = Manrope({
  subsets: ['latin'],
  variable: '--font-manrope',
  display: 'swap',
});

const redHatMono = Red_Hat_Mono({
  subsets: ['latin'],
  variable: '--font-redhat-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'DriverSetu — Your Car. Your Driver. Your Journey.',
  description:
    'India-first professional driver-booking marketplace. Verified chauffeurs for your own vehicle.',
  icons: {
    icon: '/icons/driversetu_pwa_icon_svg.svg',
    apple: '/icons/driversetu_app_icon_square.jpeg',
  },
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const messages = await getMessages();
  const direction = getLocaleDirection(locale as AppLocale);

  return (
    <html
      lang={locale}
      dir={direction}
      className={`${inter.variable} ${manrope.variable} ${redHatMono.variable}`}
    >
      <body className="min-h-screen bg-background text-foreground antialiased">
        <NextIntlClientProvider messages={messages}>
          {children}
          <PwaManager />
          <Toaster />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

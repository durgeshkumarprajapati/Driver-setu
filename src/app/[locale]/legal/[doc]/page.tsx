import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SiteFooter } from '@/components/layouts/site-footer';
import { SiteHeader } from '@/components/layouts/site-header';
import { LEGAL_DOCS, type LegalDocKind } from '@/config/legal';
import { LegalDocument } from '@/modules/legal/presentation/legal-document';

const isKind = (v: string): v is LegalDocKind => (LEGAL_DOCS as readonly string[]).includes(v);

export function generateStaticParams() {
  return LEGAL_DOCS.map((doc) => ({ doc }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; doc: string }>;
}): Promise<Metadata> {
  const { doc } = await params;
  if (!isKind(doc)) return {};
  const t = await getTranslations('legal');
  return { title: t(`${doc}Title` as 'termsTitle' | 'privacyTitle' | 'cancellationTitle') };
}

export default async function LegalPage({
  params,
}: {
  params: Promise<{ locale: string; doc: string }>;
}) {
  const { locale, doc } = await params;
  setRequestLocale(locale);
  if (!isKind(doc)) notFound();

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <LegalDocument kind={doc} locale={locale} />
      </main>
      <SiteFooter />
    </div>
  );
}

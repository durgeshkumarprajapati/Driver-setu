import { RequesterListPage } from '@/modules/support/presentation/requester-pages';

export const dynamic = 'force-dynamic';

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  return <RequesterListPage portal="CUSTOMER" locale={locale} searchParams={await searchParams} />;
}

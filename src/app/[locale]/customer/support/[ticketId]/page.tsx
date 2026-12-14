import { RequesterDetailPage } from '@/modules/support/presentation/requester-pages';

export const dynamic = 'force-dynamic';

export default async function Page({
  params,
}: {
  params: Promise<{ locale: string; ticketId: string }>;
}) {
  const { locale, ticketId } = await params;
  return <RequesterDetailPage portal="CUSTOMER" locale={locale} ticketId={ticketId} />;
}

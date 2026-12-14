import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import {
  getRequesterSession,
  RequesterPageFrame,
  RequesterUnauthorized,
  SUPPORT_BASE_PATH,
  type RequesterPortal,
} from '@/modules/support/presentation/requester-page-frame';
import {
  listMySupportTickets,
  getMySupportTicket,
} from '@/modules/support/application/support-service';
import { listTicketsQuerySchema } from '@/modules/support/validation/support-schema';
import { NotFoundError } from '@/shared/errors';
import { prisma } from '@/shared/database/prisma';
import { SupportTicketList } from '@/modules/support/presentation/ticket-list';
import { NewTicketForm } from '@/modules/support/presentation/new-ticket-form';
import { SupportTicketDetailView } from '@/modules/support/presentation/ticket-detail-view';

type SearchParams = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export async function RequesterListPage({
  portal,
  locale,
  searchParams,
}: {
  portal: RequesterPortal;
  locale: string;
  searchParams: SearchParams;
}) {
  setRequestLocale(locale);
  const session = await getRequesterSession(locale, portal);
  if (!session) return <RequesterUnauthorized />;
  const parsed = listTicketsQuerySchema.safeParse({
    group: first(searchParams.group),
    page: first(searchParams.page),
  });
  const query = parsed.success ? parsed.data : listTicketsQuerySchema.parse({});
  const data = await listMySupportTickets(session.authSession, query);
  return (
    <RequesterPageFrame portal={portal} session={session}>
      <SupportTicketList data={data} group={query.group} basePath={SUPPORT_BASE_PATH[portal]} />
    </RequesterPageFrame>
  );
}

export async function RequesterNewPage({
  portal,
  locale,
  searchParams,
}: {
  portal: RequesterPortal;
  locale: string;
  searchParams: SearchParams;
}) {
  setRequestLocale(locale);
  const session = await getRequesterSession(locale, portal);
  if (!session) return <RequesterUnauthorized />;

  // Pre-fill from ?bookingId= only when the booking really belongs to the requester.
  let bookingId: string | undefined;
  let bookingRef: string | null = null;
  const requested = first(searchParams.bookingId)?.trim();
  if (requested && requested.length <= 64) {
    const booking = await prisma.booking.findFirst({
      where:
        portal === 'CUSTOMER'
          ? { id: requested, customerUserId: session.userId }
          : { id: requested, driverProfile: { userId: session.userId } },
      select: { id: true, bookingRef: true },
    });
    if (booking) {
      bookingId = booking.id;
      bookingRef = booking.bookingRef;
    }
  }

  return (
    <RequesterPageFrame portal={portal} session={session}>
      <NewTicketForm
        portal={portal}
        basePath={SUPPORT_BASE_PATH[portal]}
        bookingId={bookingId}
        bookingRef={bookingRef}
      />
    </RequesterPageFrame>
  );
}

export async function RequesterDetailPage({
  portal,
  locale,
  ticketId,
}: {
  portal: RequesterPortal;
  locale: string;
  ticketId: string;
}) {
  setRequestLocale(locale);
  const session = await getRequesterSession(locale, portal);
  if (!session) return <RequesterUnauthorized />;
  let ticket;
  try {
    ticket = await getMySupportTicket(session.authSession, ticketId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  return (
    <RequesterPageFrame portal={portal} session={session}>
      <SupportTicketDetailView ticket={ticket} basePath={SUPPORT_BASE_PATH[portal]} />
    </RequesterPageFrame>
  );
}

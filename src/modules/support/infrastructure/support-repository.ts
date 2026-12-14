import { Prisma } from '@/generated/prisma/client';
import {
  ACTIVE_STATUSES,
  MAX_ACTIVE_TICKETS_PER_USER,
  SUPPORT_TICKET_STATUSES,
  canAdminReply,
  canRequesterClose,
  canRequesterReply,
  derivePriority,
  generateTicketRef,
  isValidAdminTransition,
  messageAuthorKind,
  statusAfterRequesterReply,
  statusesForGroup,
  type AdminReplyStatus,
  type SupportTicketCategoryValue,
  type SupportTicketPriorityValue,
  type SupportTicketStatusValue,
} from '@/modules/support/domain/support-rules';
import type { AdminListQuery, ListTicketsQuery } from '@/modules/support/validation/support-schema';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/shared/errors';

export type RequesterRole = 'CUSTOMER' | 'DRIVER';

export interface TicketSummaryDto {
  id: string;
  ticketRef: string;
  subject: string;
  category: SupportTicketCategoryValue;
  priority: SupportTicketPriorityValue;
  status: SupportTicketStatusValue;
  lastMessageAt: string;
  createdAt: string;
}

export interface TicketMessageDto {
  id: string;
  authorKind: 'you' | 'support' | 'requester';
  authorName: string | null;
  body: string;
  isInternalNote: boolean;
  createdAt: string;
}

export interface TicketDetailDto extends TicketSummaryDto {
  requesterRole: RequesterRole;
  bookingRef: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  messages: TicketMessageDto[];
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminTicketSummaryDto extends TicketSummaryDto {
  requesterRole: RequesterRole;
  requesterName: string;
  requesterMobile: string | null;
  assignedAdminId: string | null;
  bookingRef: string | null;
}

export interface AdminTicketDetailDto extends AdminTicketSummaryDto {
  bookingId: string | null;
  assignedAdminName: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  messages: TicketMessageDto[];
}

type TicketRow = {
  id: string;
  ticketRef: string;
  subject: string;
  category: SupportTicketCategoryValue;
  priority: SupportTicketPriorityValue;
  status: SupportTicketStatusValue;
  lastMessageAt: Date;
  createdAt: Date;
};

function mapSummary(row: TicketRow): TicketSummaryDto {
  return {
    id: row.id,
    ticketRef: row.ticketRef,
    subject: row.subject,
    category: row.category,
    priority: row.priority,
    status: row.status,
    lastMessageAt: row.lastMessageAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function paged<T>(items: T[], total: number, page: number, pageSize: number): Paged<T> {
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

function isRefCollision(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') return false;
  const target = (err.meta as { target?: unknown } | undefined)?.target;
  return Array.isArray(target)
    ? target.includes('ticketRef')
    : String(target ?? '').includes('ticketRef');
}

const SERIALIZABLE = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable } as const;

/* ------------------------------ requester side ------------------------------ */

export async function createTicketRepo(
  userId: string,
  requesterRole: RequesterRole,
  input: {
    category: SupportTicketCategoryValue;
    subject: string;
    message: string;
    bookingId?: string;
  }
): Promise<TicketSummaryDto> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const row = await withSerializableRetry(() =>
        prisma.$transaction(async (tx) => {
          const active = await tx.supportTicket.count({
            where: { userId, status: { in: [...ACTIVE_STATUSES] } },
          });
          if (active >= MAX_ACTIVE_TICKETS_PER_USER) {
            throw new ConflictError(
              `You already have ${MAX_ACTIVE_TICKETS_PER_USER} open tickets. Please wait for a reply or close one first.`
            );
          }

          if (input.bookingId) {
            const booking = await tx.booking.findFirst({
              where:
                requesterRole === 'CUSTOMER'
                  ? { id: input.bookingId, customerUserId: userId }
                  : { id: input.bookingId, driverProfile: { userId } },
              select: { id: true },
            });
            if (!booking) throw new NotFoundError('Booking not found');
          }

          return tx.supportTicket.create({
            data: {
              ticketRef: generateTicketRef(),
              userId,
              requesterRole,
              category: input.category,
              priority: derivePriority(input.category),
              subject: input.subject,
              bookingId: input.bookingId ?? null,
              messages: {
                create: { authorUserId: userId, authorRole: requesterRole, body: input.message },
              },
            },
          });
        }, SERIALIZABLE)
      );
      return mapSummary(row);
    } catch (err) {
      if (isRefCollision(err)) continue;
      throw err;
    }
  }
  throw new ConflictError('Could not allocate a ticket reference. Please try again.');
}

export async function listMyTicketsRepo(
  userId: string,
  query: ListTicketsQuery
): Promise<Paged<TicketSummaryDto>> {
  const statuses = statusesForGroup(query.group);
  const where: Prisma.SupportTicketWhereInput = {
    userId,
    ...(statuses ? { status: { in: [...statuses] } } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.supportTicket.findMany({
      where,
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.supportTicket.count({ where }),
  ]);
  return paged(rows.map(mapSummary), total, query.page, query.pageSize);
}

export async function getMyTicketRepo(userId: string, ticketId: string): Promise<TicketDetailDto> {
  const row = await prisma.supportTicket.findFirst({
    where: { id: ticketId, userId },
    include: {
      booking: { select: { bookingRef: true } },
      messages: {
        where: { isInternalNote: false },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });
  if (!row) throw new NotFoundError('Ticket not found');
  return {
    ...mapSummary(row),
    requesterRole: row.requesterRole as RequesterRole,
    bookingRef: row.booking?.bookingRef ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    closedAt: row.closedAt?.toISOString() ?? null,
    messages: row.messages.map((m) => ({
      id: m.id,
      authorKind: messageAuthorKind(m.authorRole, userId, m.authorUserId),
      authorName: null,
      body: m.body,
      isInternalNote: false,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export async function replyToMyTicketRepo(
  userId: string,
  ticketId: string,
  message: string
): Promise<{ status: SupportTicketStatusValue; messageId: string }> {
  return withSerializableRetry(() =>
    prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findFirst({
        where: { id: ticketId, userId },
        select: { id: true, status: true, requesterRole: true },
      });
      if (!ticket) throw new NotFoundError('Ticket not found');
      if (!canRequesterReply(ticket.status)) {
        throw new ConflictError('This ticket is closed. Please open a new ticket.');
      }
      const next = statusAfterRequesterReply(ticket.status);
      const msg = await tx.supportTicketMessage.create({
        data: { ticketId, authorUserId: userId, authorRole: ticket.requesterRole, body: message },
      });
      await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          status: next,
          lastMessageAt: msg.createdAt,
          ...(ticket.status === 'RESOLVED' ? { resolvedAt: null } : {}),
        },
      });
      return { status: next, messageId: msg.id };
    }, SERIALIZABLE)
  );
}

export async function closeMyTicketRepo(
  userId: string,
  ticketId: string
): Promise<{ status: SupportTicketStatusValue }> {
  return withSerializableRetry(() =>
    prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findFirst({
        where: { id: ticketId, userId },
        select: { id: true, status: true },
      });
      if (!ticket) throw new NotFoundError('Ticket not found');
      if (!canRequesterClose(ticket.status)) {
        throw new ConflictError('This ticket is already closed.');
      }
      await tx.supportTicket.update({
        where: { id: ticketId },
        data: { status: 'CLOSED', closedAt: new Date() },
      });
      return { status: 'CLOSED' as const };
    }, SERIALIZABLE)
  );
}

/* -------------------------------- admin side -------------------------------- */

const ADMIN_INCLUDE = {
  user: { select: { fullName: true, normalizedMobile: true } },
  booking: { select: { bookingRef: true } },
} satisfies Prisma.SupportTicketInclude;

function mapAdminSummary(
  row: TicketRow & {
    requesterRole: string;
    assignedAdminId: string | null;
    user: { fullName: string; normalizedMobile: string | null };
    booking: { bookingRef: string } | null;
  }
): AdminTicketSummaryDto {
  return {
    ...mapSummary(row),
    requesterRole: row.requesterRole as RequesterRole,
    requesterName: row.user.fullName,
    requesterMobile: row.user.normalizedMobile,
    assignedAdminId: row.assignedAdminId,
    bookingRef: row.booking?.bookingRef ?? null,
  };
}

export async function listAdminTicketsRepo(
  query: AdminListQuery
): Promise<Paged<AdminTicketSummaryDto> & { counts: Record<SupportTicketStatusValue, number> }> {
  const and: Prisma.SupportTicketWhereInput[] = [];
  if (query.status === 'ACTIVE') and.push({ status: { in: ['OPEN', 'IN_PROGRESS'] } });
  else if (query.status) and.push({ status: query.status });
  if (query.category) and.push({ category: query.category });
  if (query.requesterRole) and.push({ requesterRole: query.requesterRole });
  if (query.priority) and.push({ priority: query.priority });
  if (query.q) {
    and.push({
      OR: [
        { ticketRef: { contains: query.q, mode: 'insensitive' } },
        { user: { fullName: { contains: query.q, mode: 'insensitive' } } },
        { user: { normalizedMobile: { contains: query.q } } },
      ],
    });
  }
  const where: Prisma.SupportTicketWhereInput = and.length ? { AND: and } : {};

  const [rows, total, grouped] = await Promise.all([
    prisma.supportTicket.findMany({
      where,
      include: ADMIN_INCLUDE,
      // Enum order LOW < NORMAL < HIGH < URGENT: desc puts urgent first; then longest-waiting first.
      orderBy: [{ priority: 'desc' }, { lastMessageAt: 'asc' }, { id: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.supportTicket.count({ where }),
    prisma.supportTicket.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);

  const counts = Object.fromEntries(SUPPORT_TICKET_STATUSES.map((s) => [s, 0])) as Record<
    SupportTicketStatusValue,
    number
  >;
  for (const g of grouped) counts[g.status] = g._count._all;

  return { ...paged(rows.map(mapAdminSummary), total, query.page, query.pageSize), counts };
}

export async function getAdminTicketRepo(ticketId: string): Promise<AdminTicketDetailDto> {
  const row = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    include: {
      ...ADMIN_INCLUDE,
      messages: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: { author: { select: { fullName: true } } },
      },
    },
  });
  if (!row) throw new NotFoundError('Ticket not found');
  const assigned = row.assignedAdminId
    ? await prisma.user.findUnique({
        where: { id: row.assignedAdminId },
        select: { fullName: true },
      })
    : null;
  return {
    ...mapAdminSummary(row),
    bookingId: row.bookingId,
    assignedAdminName: assigned?.fullName ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    closedAt: row.closedAt?.toISOString() ?? null,
    messages: row.messages.map((m) => ({
      id: m.id,
      // Admin view: "you" is the viewing admin is resolved in the UI; here admins are all "support".
      authorKind: m.authorRole === 'ADMIN' ? 'support' : 'requester',
      authorName: m.author.fullName,
      body: m.body,
      isInternalNote: m.isInternalNote,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export interface AdminReplyResult {
  messageId: string;
  status: SupportTicketStatusValue;
  requesterUserId: string;
  requesterRole: RequesterRole;
  ticketRef: string;
}

export async function adminReplyRepo(
  adminUserId: string,
  ticketId: string,
  message: string,
  nextStatus: AdminReplyStatus
): Promise<AdminReplyResult> {
  return withSerializableRetry(() =>
    prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) throw new NotFoundError('Ticket not found');
      if (!canAdminReply(ticket.status)) {
        throw new ConflictError('This ticket is closed. Reopen it before replying.');
      }
      const msg = await tx.supportTicketMessage.create({
        data: { ticketId, authorUserId: adminUserId, authorRole: 'ADMIN', body: message },
      });
      await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          status: nextStatus,
          lastMessageAt: msg.createdAt,
          assignedAdminId: ticket.assignedAdminId ?? adminUserId,
          resolvedAt: nextStatus === 'RESOLVED' ? new Date() : null,
        },
      });
      await tx.adminAuditLog.create({
        data: {
          adminUserId,
          action: 'SUPPORT_TICKET_REPLIED',
          targetType: 'SupportTicket',
          targetId: ticketId,
          metadataJson: {
            ticketRef: ticket.ticketRef,
            messageId: msg.id,
            previousStatus: ticket.status,
            nextStatus,
          },
        },
      });
      return {
        messageId: msg.id,
        status: nextStatus,
        requesterUserId: ticket.userId,
        requesterRole: ticket.requesterRole as RequesterRole,
        ticketRef: ticket.ticketRef,
      };
    }, SERIALIZABLE)
  );
}

export async function adminAddNoteRepo(
  adminUserId: string,
  ticketId: string,
  message: string
): Promise<{ messageId: string }> {
  return prisma.$transaction(async (tx) => {
    const ticket = await tx.supportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, ticketRef: true },
    });
    if (!ticket) throw new NotFoundError('Ticket not found');
    const msg = await tx.supportTicketMessage.create({
      data: {
        ticketId,
        authorUserId: adminUserId,
        authorRole: 'ADMIN',
        body: message,
        isInternalNote: true,
      },
    });
    await tx.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'SUPPORT_TICKET_NOTE_ADDED',
        targetType: 'SupportTicket',
        targetId: ticketId,
        metadataJson: { ticketRef: ticket.ticketRef, messageId: msg.id },
      },
    });
    return { messageId: msg.id };
  });
}

export interface AdminStatusResult {
  auditLogId: string;
  status: SupportTicketStatusValue;
  requesterUserId: string;
  requesterRole: RequesterRole;
  ticketRef: string;
}

export async function adminSetStatusRepo(
  adminUserId: string,
  ticketId: string,
  status: SupportTicketStatusValue
): Promise<AdminStatusResult> {
  return withSerializableRetry(() =>
    prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) throw new NotFoundError('Ticket not found');
      if (!isValidAdminTransition(ticket.status, status)) {
        throw new ValidationError(`Cannot change a ${ticket.status} ticket to ${status}.`, {
          from: ticket.status,
          to: status,
        });
      }
      const now = new Date();
      await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          status,
          resolvedAt: status === 'RESOLVED' ? now : null,
          closedAt: status === 'CLOSED' ? now : null,
        },
      });
      const audit = await tx.adminAuditLog.create({
        data: {
          adminUserId,
          action: `SUPPORT_TICKET_${status}`,
          targetType: 'SupportTicket',
          targetId: ticketId,
          metadataJson: {
            ticketRef: ticket.ticketRef,
            previousStatus: ticket.status,
            nextStatus: status,
          },
        },
      });
      return {
        auditLogId: audit.id,
        status,
        requesterUserId: ticket.userId,
        requesterRole: ticket.requesterRole as RequesterRole,
        ticketRef: ticket.ticketRef,
      };
    }, SERIALIZABLE)
  );
}

export async function adminSetPriorityRepo(
  adminUserId: string,
  ticketId: string,
  priority: SupportTicketPriorityValue
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const ticket = await tx.supportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, ticketRef: true, priority: true },
    });
    if (!ticket) throw new NotFoundError('Ticket not found');
    await tx.supportTicket.update({ where: { id: ticketId }, data: { priority } });
    await tx.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'SUPPORT_TICKET_PRIORITY_CHANGED',
        targetType: 'SupportTicket',
        targetId: ticketId,
        metadataJson: {
          ticketRef: ticket.ticketRef,
          previousPriority: ticket.priority,
          nextPriority: priority,
        },
      },
    });
  });
}

export async function adminAssignToMeRepo(adminUserId: string, ticketId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const ticket = await tx.supportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, ticketRef: true, assignedAdminId: true },
    });
    if (!ticket) throw new NotFoundError('Ticket not found');
    await tx.supportTicket.update({
      where: { id: ticketId },
      data: { assignedAdminId: adminUserId },
    });
    await tx.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'SUPPORT_TICKET_ASSIGNED',
        targetType: 'SupportTicket',
        targetId: ticketId,
        metadataJson: { ticketRef: ticket.ticketRef, previousAssignee: ticket.assignedAdminId },
      },
    });
  });
}

/** Tickets needing admin attention (OPEN). Optional helper for badges. */
export async function countOpenTicketsRepo(): Promise<number> {
  return prisma.supportTicket.count({ where: { status: 'OPEN' } });
}

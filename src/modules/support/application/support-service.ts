import { dispatchNotification } from '@/modules/notifications';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import {
  TICKET_CREATE_LIMIT,
  TICKET_REPLY_LIMIT,
  type SupportTicketStatusValue,
} from '@/modules/support/domain/support-rules';
import {
  adminAddNoteRepo,
  adminAssignToMeRepo,
  adminReplyRepo,
  adminSetPriorityRepo,
  adminSetStatusRepo,
  closeMyTicketRepo,
  createTicketRepo,
  getAdminTicketRepo,
  getMyTicketRepo,
  listAdminTicketsRepo,
  listMyTicketsRepo,
  replyToMyTicketRepo,
  type RequesterRole,
} from '@/modules/support/infrastructure/support-repository';
import type {
  AdminListQuery,
  AdminMessageInput,
  AdminUpdateTicketInput,
  CreateTicketInput,
  ListTicketsQuery,
  ReplyTicketInput,
} from '@/modules/support/validation/support-schema';
import { assertPermission, type AuthSession } from '@/shared/auth';
import { AppError, ForbiddenError } from '@/shared/errors';

function tooMany(retryAfterSeconds: number): never {
  throw new AppError(
    'VALIDATION_ERROR',
    'Too many support requests. Please try again shortly.',
    429,
    {
      retryAfterSeconds,
    }
  );
}

/** Picks the requester role from the session. The client may only choose among roles it really has. */
export function resolveRequesterRole(actor: AuthSession, portal?: RequesterRole): RequesterRole {
  if (portal) {
    if (!actor.roles.includes(portal)) throw new ForbiddenError();
    return portal;
  }
  if (actor.roles.includes('CUSTOMER')) return 'CUSTOMER';
  if (actor.roles.includes('DRIVER')) return 'DRIVER';
  throw new ForbiddenError();
}

/* ------------------------------ requester side ------------------------------ */

export async function createSupportTicket(actor: AuthSession, input: CreateTicketInput) {
  assertPermission(actor, 'support:create_own');
  const role = resolveRequesterRole(actor, input.portal);
  const limit = await getRateLimiter().consume(
    `support-create:${actor.userId}`,
    TICKET_CREATE_LIMIT.limit,
    TICKET_CREATE_LIMIT.windowMs
  );
  if (!limit.allowed) tooMany(limit.retryAfterSeconds);
  return createTicketRepo(actor.userId, role, {
    category: input.category,
    subject: input.subject,
    message: input.message,
    bookingId: input.bookingId,
  });
}

export async function listMySupportTickets(actor: AuthSession, query: ListTicketsQuery) {
  assertPermission(actor, 'support:read_own');
  return listMyTicketsRepo(actor.userId, query);
}

export async function getMySupportTicket(actor: AuthSession, ticketId: string) {
  assertPermission(actor, 'support:read_own');
  return getMyTicketRepo(actor.userId, ticketId);
}

export async function replyToMySupportTicket(
  actor: AuthSession,
  ticketId: string,
  input: ReplyTicketInput
) {
  assertPermission(actor, 'support:create_own');
  const limit = await getRateLimiter().consume(
    `support-reply:${actor.userId}`,
    TICKET_REPLY_LIMIT.limit,
    TICKET_REPLY_LIMIT.windowMs
  );
  if (!limit.allowed) tooMany(limit.retryAfterSeconds);
  return replyToMyTicketRepo(actor.userId, ticketId, input.message);
}

export async function closeMySupportTicket(actor: AuthSession, ticketId: string) {
  assertPermission(actor, 'support:create_own');
  return closeMyTicketRepo(actor.userId, ticketId);
}

/* -------------------------------- admin side -------------------------------- */

function ticketUrl(role: RequesterRole, ticketId: string): string {
  return role === 'DRIVER' ? `/driver/support/${ticketId}` : `/customer/support/${ticketId}`;
}

const STATUS_BODY_KEY: Record<SupportTicketStatusValue, string> = {
  OPEN: 'notifications.events.supportStatusOpenBody',
  IN_PROGRESS: 'notifications.events.supportStatusInProgressBody',
  WAITING_FOR_USER: 'notifications.events.supportStatusWaitingBody',
  RESOLVED: 'notifications.events.supportStatusResolvedBody',
  CLOSED: 'notifications.events.supportStatusClosedBody',
};

export async function listAdminSupportTickets(actor: AuthSession, query: AdminListQuery) {
  assertPermission(actor, 'support:manage');
  return listAdminTicketsRepo(query);
}

export async function getAdminSupportTicket(actor: AuthSession, ticketId: string) {
  assertPermission(actor, 'support:manage');
  return getAdminTicketRepo(ticketId);
}

/**
 * Admin reply (default status WAITING_FOR_USER) or internal note. Replies notify the requester
 * (in-app + push request). Notification category is DISPUTE (the closest existing category to a
 * complaint/support thread); the idempotency key is unique per message.
 */
export async function postAdminSupportMessage(
  actor: AuthSession,
  ticketId: string,
  input: AdminMessageInput
) {
  assertPermission(actor, 'support:manage');
  const limit = await getRateLimiter().consume(`admin-support:${actor.userId}`, 60, 60_000);
  if (!limit.allowed) tooMany(limit.retryAfterSeconds);

  if (input.kind === 'NOTE') {
    const note = await adminAddNoteRepo(actor.userId, ticketId, input.message);
    return { messageId: note.messageId, status: null as SupportTicketStatusValue | null };
  }
  const result = await adminReplyRepo(
    actor.userId,
    ticketId,
    input.message,
    input.nextStatus ?? 'WAITING_FOR_USER'
  );
  await dispatchNotification({
    recipientUserId: result.requesterUserId,
    category: 'DISPUTE',
    eventKey: 'support.reply',
    idempotencyKey: `support.reply:${result.messageId}`,
    titleKey: 'notifications.events.supportReplyTitle',
    bodyKey: 'notifications.events.supportReplyBody',
    params: { ticketRef: result.ticketRef },
    actionUrl: ticketUrl(result.requesterRole, ticketId),
    requestedChannels: ['PUSH'],
  });
  return { messageId: result.messageId, status: result.status as SupportTicketStatusValue | null };
}

export async function updateAdminSupportTicket(
  actor: AuthSession,
  ticketId: string,
  input: AdminUpdateTicketInput
) {
  assertPermission(actor, 'support:manage');
  const limit = await getRateLimiter().consume(`admin-support:${actor.userId}`, 60, 60_000);
  if (!limit.allowed) tooMany(limit.retryAfterSeconds);

  switch (input.action) {
    case 'SET_PRIORITY':
      await adminSetPriorityRepo(actor.userId, ticketId, input.priority);
      return;
    case 'ASSIGN_TO_ME':
      await adminAssignToMeRepo(actor.userId, ticketId);
      return;
    case 'SET_STATUS': {
      const result = await adminSetStatusRepo(actor.userId, ticketId, input.status);
      await dispatchNotification({
        recipientUserId: result.requesterUserId,
        category: 'DISPUTE',
        eventKey: 'support.status',
        idempotencyKey: `support.status:${result.auditLogId}`,
        titleKey: 'notifications.events.supportStatusTitle',
        bodyKey: STATUS_BODY_KEY[result.status],
        params: { ticketRef: result.ticketRef },
        actionUrl: ticketUrl(result.requesterRole, ticketId),
        requestedChannels: ['PUSH'],
      });
      return;
    }
  }
}

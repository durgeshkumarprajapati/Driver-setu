export const SUPPORT_TICKET_STATUSES = [
  'OPEN',
  'IN_PROGRESS',
  'WAITING_FOR_USER',
  'RESOLVED',
  'CLOSED',
] as const;
export type SupportTicketStatusValue = (typeof SUPPORT_TICKET_STATUSES)[number];

export const SUPPORT_TICKET_CATEGORIES = [
  'BOOKING',
  'PAYMENT',
  'REFUND',
  'TRIP',
  'ACCOUNT',
  'KYC',
  'SAFETY',
  'APP_ISSUE',
  'OTHER',
] as const;
export type SupportTicketCategoryValue = (typeof SUPPORT_TICKET_CATEGORIES)[number];

export const SUPPORT_TICKET_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type SupportTicketPriorityValue = (typeof SUPPORT_TICKET_PRIORITIES)[number];

export const SUPPORT_SUBJECT_MIN = 3;
export const SUPPORT_SUBJECT_MAX = 120;
export const SUPPORT_MESSAGE_MIN = 3;
export const SUPPORT_MESSAGE_MAX = 2000;
export const SUPPORT_REPLY_MIN = 1;

/** Max tickets a user may have in OPEN / IN_PROGRESS / WAITING_FOR_USER at once. */
export const MAX_ACTIVE_TICKETS_PER_USER = 10;
/** Ticket creation rate limit: 5 per 10 minutes per user. */
export const TICKET_CREATE_LIMIT = { limit: 5, windowMs: 10 * 60_000 } as const;
/** Reply rate limit (requester): 20 per 10 minutes per user. */
export const TICKET_REPLY_LIMIT = { limit: 20, windowMs: 10 * 60_000 } as const;

export const ACTIVE_STATUSES: readonly SupportTicketStatusValue[] = [
  'OPEN',
  'IN_PROGRESS',
  'WAITING_FOR_USER',
];

/** Requester-facing list filter groups. */
export const STATUS_GROUPS = ['all', 'open', 'resolved', 'closed'] as const;
export type StatusGroup = (typeof STATUS_GROUPS)[number];

export function statusesForGroup(group: StatusGroup): readonly SupportTicketStatusValue[] | null {
  switch (group) {
    case 'open':
      return ACTIVE_STATUSES;
    case 'resolved':
      return ['RESOLVED'];
    case 'closed':
      return ['CLOSED'];
    default:
      return null;
  }
}

/** SAFETY => URGENT, PAYMENT/REFUND => HIGH, everything else NORMAL. */
export function derivePriority(category: SupportTicketCategoryValue): SupportTicketPriorityValue {
  if (category === 'SAFETY') return 'URGENT';
  if (category === 'PAYMENT' || category === 'REFUND') return 'HIGH';
  return 'NORMAL';
}

const REF_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export const TICKET_REF_PATTERN = /^ST-\d{4}-[A-Z0-9]{5}$/;

/** `ST-<year>-<5 uppercase alphanumerics>`. `random` must return [0,1) (injectable for tests). */
export function generateTicketRef(now: Date = new Date(), random: () => number = Math.random) {
  let suffix = '';
  for (let i = 0; i < 5; i += 1) {
    suffix +=
      REF_ALPHABET[Math.min(REF_ALPHABET.length - 1, Math.floor(random() * REF_ALPHABET.length))];
  }
  return `ST-${now.getUTCFullYear()}-${suffix}`;
}

/** Requester can reply unless the ticket is CLOSED. */
export function canRequesterReply(status: SupportTicketStatusValue): boolean {
  return status !== 'CLOSED';
}

/** Requester reply: RESOLVED reopens, WAITING_FOR_USER returns to OPEN (needs admin attention). */
export function statusAfterRequesterReply(
  status: SupportTicketStatusValue
): SupportTicketStatusValue {
  if (status === 'RESOLVED' || status === 'WAITING_FOR_USER') return 'OPEN';
  return status;
}

export function canRequesterClose(status: SupportTicketStatusValue): boolean {
  return status !== 'CLOSED';
}

export const ADMIN_REPLY_STATUSES = ['WAITING_FOR_USER', 'IN_PROGRESS', 'RESOLVED'] as const;
export type AdminReplyStatus = (typeof ADMIN_REPLY_STATUSES)[number];

/** Admin may move a ticket to any other status; a CLOSED ticket can only be reopened to OPEN. */
export function isValidAdminTransition(
  from: SupportTicketStatusValue,
  to: SupportTicketStatusValue
): boolean {
  if (from === to) return false;
  if (from === 'CLOSED') return to === 'OPEN';
  return true;
}

export function canAdminReply(status: SupportTicketStatusValue): boolean {
  return status !== 'CLOSED';
}

/** Admin-visible author label key for a message. */
export function messageAuthorKind(
  authorRole: 'CUSTOMER' | 'DRIVER' | 'ADMIN',
  viewerUserId: string,
  authorUserId: string
): 'you' | 'support' | 'requester' {
  if (authorRole === 'ADMIN') return 'support';
  return authorUserId === viewerUserId ? 'you' : 'requester';
}

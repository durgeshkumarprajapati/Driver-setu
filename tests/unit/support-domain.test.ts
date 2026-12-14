import { describe, expect, it } from 'vitest';
import {
  ACTIVE_STATUSES,
  SUPPORT_TICKET_CATEGORIES,
  TICKET_REF_PATTERN,
  canAdminReply,
  canRequesterClose,
  canRequesterReply,
  derivePriority,
  generateTicketRef,
  isValidAdminTransition,
  statusAfterRequesterReply,
  statusesForGroup,
} from '@/modules/support/domain/support-rules';
import {
  adminListQuerySchema,
  adminMessageSchema,
  adminUpdateTicketSchema,
  createTicketSchema,
  listTicketsQuerySchema,
  replyTicketSchema,
} from '@/modules/support/validation/support-schema';

describe('support ticket domain rules', () => {
  it('derives priority from category', () => {
    expect(derivePriority('SAFETY')).toBe('URGENT');
    expect(derivePriority('PAYMENT')).toBe('HIGH');
    expect(derivePriority('REFUND')).toBe('HIGH');
    for (const c of SUPPORT_TICKET_CATEGORIES.filter(
      (x) => !['SAFETY', 'PAYMENT', 'REFUND'].includes(x)
    )) {
      expect(derivePriority(c)).toBe('NORMAL');
    }
  });

  it('generates refs in ST-<year>-<5 alphanumerics> format', () => {
    const ref = generateTicketRef(new Date('2026-03-01T00:00:00Z'));
    expect(ref).toMatch(TICKET_REF_PATTERN);
    expect(ref.startsWith('ST-2026-')).toBe(true);
    for (let i = 0; i < 200; i += 1) expect(generateTicketRef()).toMatch(TICKET_REF_PATTERN);
    expect(generateTicketRef(new Date('2026-01-01T00:00:00Z'), () => 0)).toBe('ST-2026-AAAAA');
    expect(generateTicketRef(new Date('2026-01-01T00:00:00Z'), () => 0.999999)).toBe(
      'ST-2026-99999'
    );
  });

  it('applies requester reply transitions', () => {
    expect(statusAfterRequesterReply('RESOLVED')).toBe('OPEN');
    expect(statusAfterRequesterReply('WAITING_FOR_USER')).toBe('OPEN');
    expect(statusAfterRequesterReply('OPEN')).toBe('OPEN');
    expect(statusAfterRequesterReply('IN_PROGRESS')).toBe('IN_PROGRESS');
    expect(canRequesterReply('CLOSED')).toBe(false);
    expect(canRequesterReply('RESOLVED')).toBe(true);
    expect(canRequesterClose('CLOSED')).toBe(false);
    expect(canRequesterClose('OPEN')).toBe(true);
  });

  it('applies admin transition rules', () => {
    expect(isValidAdminTransition('OPEN', 'OPEN')).toBe(false);
    expect(isValidAdminTransition('OPEN', 'RESOLVED')).toBe(true);
    expect(isValidAdminTransition('RESOLVED', 'CLOSED')).toBe(true);
    expect(isValidAdminTransition('CLOSED', 'OPEN')).toBe(true);
    expect(isValidAdminTransition('CLOSED', 'RESOLVED')).toBe(false);
    expect(canAdminReply('CLOSED')).toBe(false);
    expect(canAdminReply('RESOLVED')).toBe(true);
  });

  it('maps list filter groups to statuses', () => {
    expect(statusesForGroup('all')).toBeNull();
    expect(statusesForGroup('open')).toEqual(ACTIVE_STATUSES);
    expect(statusesForGroup('resolved')).toEqual(['RESOLVED']);
    expect(statusesForGroup('closed')).toEqual(['CLOSED']);
  });
});

describe('support zod schemas', () => {
  const valid = { category: 'BOOKING', subject: 'Late driver', message: 'He was late.' };

  it('accepts a valid ticket and trims input', () => {
    const r = createTicketSchema.parse({ ...valid, subject: '  Late driver  ' });
    expect(r.subject).toBe('Late driver');
  });

  it('enforces subject and message length bounds', () => {
    expect(createTicketSchema.safeParse({ ...valid, subject: 'ab' }).success).toBe(false);
    expect(createTicketSchema.safeParse({ ...valid, subject: 'a'.repeat(121) }).success).toBe(
      false
    );
    expect(createTicketSchema.safeParse({ ...valid, subject: 'a'.repeat(120) }).success).toBe(true);
    expect(createTicketSchema.safeParse({ ...valid, message: 'hi' }).success).toBe(false);
    expect(createTicketSchema.safeParse({ ...valid, message: 'a'.repeat(2001) }).success).toBe(
      false
    );
    expect(createTicketSchema.safeParse({ ...valid, message: 'a'.repeat(2000) }).success).toBe(
      true
    );
    expect(createTicketSchema.safeParse({ ...valid, message: '     ' }).success).toBe(false);
  });

  it('rejects unknown categories and unknown keys', () => {
    expect(createTicketSchema.safeParse({ ...valid, category: 'NOPE' }).success).toBe(false);
    expect(createTicketSchema.safeParse({ ...valid, userId: 'x' }).success).toBe(false);
    expect(createTicketSchema.safeParse({ ...valid, priority: 'URGENT' }).success).toBe(false);
  });

  it('validates replies (1-2000, not blank)', () => {
    expect(replyTicketSchema.safeParse({ message: 'a' }).success).toBe(true);
    expect(replyTicketSchema.safeParse({ message: '   ' }).success).toBe(false);
    expect(replyTicketSchema.safeParse({ message: 'a'.repeat(2001) }).success).toBe(false);
    expect(replyTicketSchema.safeParse({ message: 'ok', extra: 1 }).success).toBe(false);
  });

  it('validates list queries with defaults', () => {
    expect(listTicketsQuerySchema.parse({})).toEqual({ group: 'all', page: 1, pageSize: 10 });
    expect(listTicketsQuerySchema.safeParse({ group: 'bogus' }).success).toBe(false);
    expect(listTicketsQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(adminListQuerySchema.parse({ status: 'ACTIVE', page: '2' })).toMatchObject({
      status: 'ACTIVE',
      page: 2,
    });
    expect(adminListQuerySchema.safeParse({ priority: 'EXTREME' }).success).toBe(false);
  });

  it('validates admin message and update payloads', () => {
    expect(adminMessageSchema.safeParse({ kind: 'REPLY', message: 'hello' }).success).toBe(true);
    expect(
      adminMessageSchema.safeParse({ kind: 'REPLY', message: 'hi', nextStatus: 'CLOSED' }).success
    ).toBe(false);
    expect(adminMessageSchema.safeParse({ kind: 'NOTE', message: 'x' }).success).toBe(true);
    expect(adminMessageSchema.safeParse({ kind: 'NOTE', message: ' ' }).success).toBe(false);
    expect(
      adminUpdateTicketSchema.safeParse({ action: 'SET_STATUS', status: 'RESOLVED' }).success
    ).toBe(true);
    expect(
      adminUpdateTicketSchema.safeParse({ action: 'SET_PRIORITY', priority: 'LOW' }).success
    ).toBe(true);
    expect(adminUpdateTicketSchema.safeParse({ action: 'ASSIGN_TO_ME' }).success).toBe(true);
    expect(adminUpdateTicketSchema.safeParse({ action: 'SET_STATUS' }).success).toBe(false);
  });
});

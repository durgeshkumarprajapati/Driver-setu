import { z } from 'zod';
import {
  ADMIN_REPLY_STATUSES,
  STATUS_GROUPS,
  SUPPORT_MESSAGE_MAX,
  SUPPORT_MESSAGE_MIN,
  SUPPORT_REPLY_MIN,
  SUPPORT_SUBJECT_MAX,
  SUPPORT_SUBJECT_MIN,
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
} from '@/modules/support/domain/support-rules';

export const createTicketSchema = z
  .object({
    category: z.enum(SUPPORT_TICKET_CATEGORIES),
    subject: z.string().trim().min(SUPPORT_SUBJECT_MIN).max(SUPPORT_SUBJECT_MAX),
    message: z.string().trim().min(SUPPORT_MESSAGE_MIN).max(SUPPORT_MESSAGE_MAX),
    bookingId: z.string().trim().min(1).max(64).optional(),
    portal: z.enum(['CUSTOMER', 'DRIVER']).optional(),
  })
  .strict();
export type CreateTicketInput = z.infer<typeof createTicketSchema>;

export const replyTicketSchema = z
  .object({
    message: z.string().trim().min(SUPPORT_REPLY_MIN).max(SUPPORT_MESSAGE_MAX),
  })
  .strict();
export type ReplyTicketInput = z.infer<typeof replyTicketSchema>;

export const listTicketsQuerySchema = z
  .object({
    group: z.enum(STATUS_GROUPS).default('all'),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(10),
  })
  .strict();
export type ListTicketsQuery = z.infer<typeof listTicketsQuerySchema>;

export const adminListQuerySchema = z
  .object({
    status: z.enum([...SUPPORT_TICKET_STATUSES, 'ACTIVE']).optional(),
    category: z.enum(SUPPORT_TICKET_CATEGORIES).optional(),
    requesterRole: z.enum(['CUSTOMER', 'DRIVER']).optional(),
    priority: z.enum(SUPPORT_TICKET_PRIORITIES).optional(),
    q: z.string().trim().max(60).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export type AdminListQuery = z.infer<typeof adminListQuerySchema>;

export const adminMessageSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('REPLY'),
      message: z.string().trim().min(SUPPORT_REPLY_MIN).max(SUPPORT_MESSAGE_MAX),
      nextStatus: z.enum(ADMIN_REPLY_STATUSES).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('NOTE'),
      message: z.string().trim().min(SUPPORT_REPLY_MIN).max(SUPPORT_MESSAGE_MAX),
    })
    .strict(),
]);
export type AdminMessageInput = z.infer<typeof adminMessageSchema>;

export const adminUpdateTicketSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('SET_STATUS'), status: z.enum(SUPPORT_TICKET_STATUSES) }).strict(),
  z
    .object({ action: z.literal('SET_PRIORITY'), priority: z.enum(SUPPORT_TICKET_PRIORITIES) })
    .strict(),
  z.object({ action: z.literal('ASSIGN_TO_ME') }).strict(),
]);
export type AdminUpdateTicketInput = z.infer<typeof adminUpdateTicketSchema>;

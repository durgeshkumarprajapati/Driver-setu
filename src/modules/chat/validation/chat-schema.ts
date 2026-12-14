import { z } from 'zod';
import {
  CHAT_BODY_MAX,
  CHAT_BODY_MIN,
  CHAT_MAX_PAGE_SIZE,
  CHAT_RAW_BODY_MAX,
  normalizeChatBody,
} from '@/modules/chat/domain/chat-rules';

export const sendMessageSchema = z
  .object({
    body: z
      .string()
      .max(CHAT_RAW_BODY_MAX)
      .transform(normalizeChatBody)
      .pipe(z.string().min(CHAT_BODY_MIN).max(CHAT_BODY_MAX)),
    /** Optional client-generated id (the UI uses it for optimistic rows). Not stored. */
    clientMessageId: z.string().uuid().optional(),
  })
  .strict();
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export const listMessagesQuerySchema = z
  .object({
    after: z.string().trim().min(1).max(64).optional(),
    limit: z.coerce.number().int().min(1).max(CHAT_MAX_PAGE_SIZE).optional(),
  })
  .strict();
export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;

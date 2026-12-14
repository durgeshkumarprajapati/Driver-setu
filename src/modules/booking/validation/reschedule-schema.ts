import { z } from 'zod';
import {
  RESCHEDULE_NOTE_MAX,
  RESCHEDULE_REASON_MAX,
} from '@/modules/booking/domain/reschedule-rules';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const createRescheduleSchema = z
  .object({
    newStartAt: z
      .string()
      .datetime({ message: 'newStartAt must be a valid ISO-8601 UTC timestamp' }),
    reason: optionalText(RESCHEDULE_REASON_MAX),
  })
  .strict();

export const respondRescheduleSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT']),
    note: optionalText(RESCHEDULE_NOTE_MAX),
  })
  .strict();

export const rescheduleIdSchema = z.string().trim().min(1).max(64);

export type CreateRescheduleInput = z.input<typeof createRescheduleSchema>;
export type RespondRescheduleInput = z.input<typeof respondRescheduleSchema>;

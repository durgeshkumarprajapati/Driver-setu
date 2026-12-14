import { z } from 'zod';

export const createAvailabilitySchema = z
  .object({
    startAt: z.string().datetime({ message: 'startAt must be a valid ISO-8601 UTC timestamp' }),
    endAt: z.string().datetime({ message: 'endAt must be a valid ISO-8601 UTC timestamp' }),
    status: z.enum(['AVAILABLE', 'UNAVAILABLE']).default('AVAILABLE'),
    note: z.string().trim().max(200).nullable().optional(),
  })
  .strict();

export const updateAvailabilitySchema = z
  .object({
    startAt: z.string().datetime().optional(),
    endAt: z.string().datetime().optional(),
    status: z.enum(['AVAILABLE', 'UNAVAILABLE']).optional(),
    note: z.string().trim().max(200).nullable().optional(),
  })
  .strict();

export type CreateAvailabilityInput = z.infer<typeof createAvailabilitySchema>;
export type UpdateAvailabilityInput = z.infer<typeof updateAvailabilitySchema>;

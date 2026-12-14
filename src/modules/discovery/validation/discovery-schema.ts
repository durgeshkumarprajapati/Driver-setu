import { z } from 'zod';

export const discoveryQuerySchema = z.object({
  city: z.string().trim().max(80).optional(),
  language: z.string().trim().max(16).optional(),
  transmission: z.enum(['MANUAL', 'AUTOMATIC']).optional(),
  minExperienceYears: z.coerce.number().int().min(0).max(60).optional(),
  startAt: z.string().datetime().optional(),
  endAt: z.string().datetime().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});

export type DiscoveryQueryInput = z.infer<typeof discoveryQuerySchema>;

import { z } from 'zod';

export const bulkRunSchema = z
  .object({
    confirm: z.literal(true),
    /** Only the drivers the admin saw in the preview are touched. */
    driverProfileIds: z.array(z.string().trim().min(1).max(60)).min(1).max(200),
  })
  .strict();

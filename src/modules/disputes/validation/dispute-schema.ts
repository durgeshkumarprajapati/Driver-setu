import { z } from 'zod';

export const createDisputeSchema = z
  .object({
    tripId: z.string().trim().min(1).max(64),
    category: z.enum([
      'SERVICE_QUALITY',
      'BILLING_ISSUE',
      'SAFETY_CONCERN',
      'DRIVER_BEHAVIOR',
      'CUSTOMER_BEHAVIOR',
      'OTHER',
    ]),
    description: z.string().trim().min(10, 'Please describe the issue (min 10 chars)').max(1000),
    evidenceRef: z.string().trim().max(200).optional(),
  })
  .strict();

export const adminUpdateDisputeSchema = z
  .object({
    status: z.enum(['UNDER_REVIEW', 'RESOLVED', 'DISMISSED']),
    resolutionNote: z.string().trim().max(1000).optional(),
    assignToSelf: z.boolean().optional(),
  })
  .strict()
  .refine(
    (d) => {
      if (d.status === 'RESOLVED' || d.status === 'DISMISSED') {
        return Boolean(d.resolutionNote && d.resolutionNote.trim().length >= 5);
      }
      return true;
    },
    {
      message: 'Resolution note (min 5 chars) is required when resolving or dismissing a dispute',
      path: ['resolutionNote'],
    }
  );

export const createReviewSchema = z
  .object({
    tripId: z.string().trim().min(1).max(64),
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().max(500).optional(),
  })
  .strict();

export const adminModerateReviewSchema = z
  .object({
    moderationStatus: z.enum(['PUBLISHED', 'FLAGGED', 'HIDDEN']),
    moderationNote: z.string().trim().max(500).optional(),
  })
  .strict();

export type CreateDisputeInput = z.infer<typeof createDisputeSchema>;
export type AdminUpdateDisputeInput = z.infer<typeof adminUpdateDisputeSchema>;
export type CreateReviewInput = z.infer<typeof createReviewSchema>;
export type AdminModerateReviewInput = z.infer<typeof adminModerateReviewSchema>;

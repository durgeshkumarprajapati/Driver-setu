import { z } from 'zod';
import { expiryDateSchema } from '@/modules/driver/validation/kyc-schema';

export const reviewKycSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    rejectionReason: z.string().trim().max(300).optional(),
    /** Admin correction of the document's expiry date (YYYY-MM-DD), validated like an upload. */
    expiresAt: expiryDateSchema.optional(),
  })
  .strict()
  .refine(
    (d) => {
      if (d.decision === 'REJECTED') {
        return Boolean(d.rejectionReason && d.rejectionReason.trim().length >= 3);
      }
      return true;
    },
    {
      message: 'Rejection reason is required when rejecting a KYC document',
      path: ['rejectionReason'],
    }
  );

export const updatePricingConfigSchema = z
  .object({
    cityHourlyBasePaise: z
      .number()
      .int('Hourly base rate must be integer paise')
      .min(1000)
      .max(1_000_000),
    platformCommissionBps: z
      .number()
      .int('Commission must be integer basis points')
      .min(0)
      .max(5000),
  })
  .strict();

export type ReviewKycInput = z.infer<typeof reviewKycSchema>;
export type UpdatePricingConfigInput = z.infer<typeof updatePricingConfigSchema>;

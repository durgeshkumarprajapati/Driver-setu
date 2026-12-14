import { z } from 'zod';
import { POLICY_BOUNDS } from '@/modules/booking/domain/booking-policy';

const bounded = (field: keyof typeof POLICY_BOUNDS) =>
  z.number().int().min(POLICY_BOUNDS[field].min).max(POLICY_BOUNDS[field].max);

/** Partial update: any subset of the five settings, at least one. */
export const updateBookingPolicySchema = z
  .object({
    freeCancelHoursBeforeStart: bounded('freeCancelHoursBeforeStart').optional(),
    lateCancelFeePercent: bounded('lateCancelFeePercent').optional(),
    noShowWaitMinutes: bounded('noShowWaitMinutes').optional(),
    paidRequestExpiryMinutes: bounded('paidRequestExpiryMinutes').optional(),
    paidRequestExpiryBeforeStartMinutes: bounded('paidRequestExpiryBeforeStartMinutes').optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'At least one setting is required',
  });

export const noShowReportSchema = z
  .object({ note: z.string().trim().max(500).optional() })
  .strict();

export const reverseNoShowSchema = z.object({ reason: z.string().trim().min(5).max(500) }).strict();

export type UpdateBookingPolicyInput = z.infer<typeof updateBookingPolicySchema>;

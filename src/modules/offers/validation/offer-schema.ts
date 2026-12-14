import { z } from 'zod';

export const createOfferSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(3, 'Coupon code must be at least 3 characters')
      .max(24)
      .regex(/^[A-Za-z0-9_-]+$/, 'Coupon code may only contain letters, numbers, - and _'),
    title: z.string().trim().min(3).max(100),
    description: z.string().trim().max(300).optional(),
    discountType: z.enum(['PERCENTAGE', 'FIXED_PAISE']),
    discountValue: z.number().int().min(1).max(1_000_000),
    minBookingPaise: z.number().int().min(0).max(10_000_000).default(0),
    maxDiscountPaise: z.number().int().min(100).max(1_000_000).nullable().optional(),
    maxTotalUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
    perCustomerLimit: z.number().int().min(1).max(100).default(1),
    validFrom: z.string().datetime(),
    validUntil: z.string().datetime(),
    isActive: z.boolean().default(true),
  })
  .strict()
  .refine((d) => new Date(d.validUntil) > new Date(d.validFrom), {
    message: 'validUntil must be after validFrom',
    path: ['validUntil'],
  })
  .refine((d) => (d.discountType === 'PERCENTAGE' ? d.discountValue <= 5000 : true), {
    message: 'Percentage discount cannot exceed 50% (5000 bps)',
    path: ['discountValue'],
  });

export const updateOfferSchema = z
  .object({
    title: z.string().trim().min(3).max(100).optional(),
    description: z.string().trim().max(300).nullable().optional(),
    isActive: z.boolean().optional(),
    maxTotalUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
    validUntil: z.string().datetime().optional(),
  })
  .strict();

export const previewCouponSchema = z
  .object({
    code: z.string().trim().min(3).max(24),
    tripId: z.string().trim().min(1).max(64),
  })
  .strict();

export type CreateOfferInput = z.infer<typeof createOfferSchema>;
export type UpdateOfferInput = z.infer<typeof updateOfferSchema>;
export type PreviewCouponInput = z.infer<typeof previewCouponSchema>;

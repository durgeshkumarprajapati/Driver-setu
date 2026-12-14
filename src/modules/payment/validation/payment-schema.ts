import { z } from 'zod';

export const createPaymentSchema = z
  .object({
    tripId: z.string().trim().min(1, 'Trip ID is required'),
    idempotencyKey: z.string().trim().min(8).max(128),
    couponCode: z.string().trim().min(3).max(24).optional(),
  })
  .strict();

export const verifyPaymentSchema = z
  .object({
    providerOrderId: z.string().trim().min(1),
    providerPaymentId: z.string().trim().min(1),
    providerSignature: z.string().trim().min(1),
  })
  .strict();

export const refundPaymentSchema = z
  .object({
    amountPaise: z.number().int('Refund amount must be integer paise').positive(),
    reason: z.string().trim().max(300).optional(),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .strict();

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
export type RefundPaymentInput = z.infer<typeof refundPaymentSchema>;

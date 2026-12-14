import { z } from 'zod';

export const verifyTripOtpSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{4}$/, 'Trip OTP must be a 4-digit code'),
  })
  .strict();

export type VerifyTripOtpInput = z.infer<typeof verifyTripOtpSchema>;

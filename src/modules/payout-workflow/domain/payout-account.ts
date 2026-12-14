import { z } from 'zod';

export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const ACCOUNT_NUMBER_PATTERN = /^\d{9,18}$/;
/** UPI virtual payment address: handle@provider. */
export const UPI_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,48}@[a-zA-Z][a-zA-Z0-9]{1,30}$/;
const HOLDER_PATTERN = /^[\p{L}][\p{L}\p{M} .'-]*$/u;

export function maskAccountNumber(last4: string): string {
  return `${'•'.repeat(6)}${last4}`;
}

export const payoutAccountSchema = z
  .object({
    accountHolderName: z
      .string()
      .trim()
      .min(2, 'Account holder name is required')
      .max(80, 'Account holder name is too long')
      .regex(HOLDER_PATTERN, 'Account holder name has invalid characters'),
    accountNumber: z
      .string()
      .trim()
      .regex(ACCOUNT_NUMBER_PATTERN, 'Account number must be 9 to 18 digits'),
    ifsc: z.string().trim().toUpperCase().regex(IFSC_PATTERN, 'IFSC must look like HDFC0001234'),
    upiId: z
      .string()
      .trim()
      .max(80)
      .optional()
      .transform((v) => (v ? v : undefined))
      .refine((v) => v === undefined || UPI_PATTERN.test(v), 'UPI ID must look like name@bank'),
  })
  .strict();

export type PayoutAccountInput = z.infer<typeof payoutAccountSchema>;

export const revealParamsSchema = z.object({ driverProfileId: z.string().trim().min(1).max(60) });

/** Safe view of a payout account: never contains the full account number. */
export interface MaskedPayoutAccountDto {
  accountHolderName: string;
  accountLast4: string;
  ifsc: string;
  upiId: string | null;
  updatedAt: string;
}

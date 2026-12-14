import { z } from 'zod';
import { ValidationError } from '@/shared/errors';
import { SUPPORTED_LOCALES } from '@/config/locales';

/** Money is always stored in integer paise (100 paise = ₹1). */
export const moneyPaiseSchema = z
  .number()
  .int('Amount must be an integer in paise')
  .nonnegative('Amount cannot be negative');

export const indianPhoneSchema = z
  .string()
  .trim()
  .regex(/^\+91[6-9]\d{9}$/, 'Phone number must be in +91XXXXXXXXXX format');

export const localeSchema = z.enum(SUPPORTED_LOCALES);

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * Parses and validates an untrusted JSON payload against a Zod schema.
 * Throws a typed ValidationError with field-level issues on failure.
 */
export function validateInput<TSchema extends z.ZodType>(
  schema: TSchema,
  input: unknown
): z.infer<TSchema> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError('Invalid request payload', {
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  return result.data;
}
